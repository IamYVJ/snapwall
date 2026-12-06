<script lang="ts">
  import type { MediaItem } from '../../../shared/types';
  import { onDestroy, tick, untrack } from 'svelte';
  import { PREVIEW_RETRY_MS, isVideo, retryUrl, timeAgo } from '../lib/format';
  import { MAX_ZOOM, TAP_ZOOM, fit, swipeOf, zoomAround, type View } from '../lib/zoom';
  import Icon from './Icon.svelte';

  let {
    items,
    index = $bindable<number | null>(null),
    ondelete,
    more = null,
    isFavourite,
    onfavourite,
  }: {
    items: MediaItem[];
    index?: number | null;
    ondelete?: (item: MediaItem) => void;
    /** Whether this device has the item among its favourites, with onfavourite to add or take it away. */
    isFavourite?: (item: MediaItem) => boolean;
    onfavourite?: (item: MediaItem) => void;
    /** Loads the wall's next page, for going on past the last photo loaded so far. Null once there's none left. */
    more?: (() => Promise<void>) | null;
  } = $props();

  const item = $derived(index === null ? null : items[index]);
  // Plain values, so what depends on them reruns when a different photo opens or the viewer opens or closes, not each
  // time the wall swaps in fresh copies of the same photos.
  const itemId = $derived(item?.id ?? null);
  const isOpen = $derived(item !== null);
  // Checked as each photo opens; the server has the final say if the time runs out while it's open.
  const canDelete = $derived(!!ondelete && !!item?.deletableUntil && item.deletableUntil > Date.now() / 1000);

  let root = $state<HTMLDivElement>();
  let stage = $state<HTMLDivElement>();
  let img = $state<HTMLImageElement>();

  /**
   * A photo opened right after its upload may not be ready yet (iPhone photos wait for Drive's copy browsers can
   * show), so it is asked for again for a while. Only the photo on screen is tracked.
   */
  let retry = $state<{ id: string; n: number; gaveUp: boolean } | null>(null);
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(retryTimer));

  function fullFailed(id: string) {
    const n = retry?.id === id ? retry.n : 0;
    clearTimeout(retryTimer);
    if (n >= PREVIEW_RETRY_MS.length) {
      retry = { id, n, gaveUp: true };
      return;
    }
    retry = { id, n, gaveUp: false };
    retryTimer = setTimeout(() => {
      if (retry?.id === id) retry = { id, n: n + 1, gaveUp: false };
    }, PREVIEW_RETRY_MS[n]);
  }
  const mine = $derived(item && retry?.id === item.id ? retry : null);

  const close = () => (index = null);

  let stepping = false;
  async function step(d: number) {
    if (index === null || !items.length || stepping) return;
    const to = index + d;
    if (to >= items.length && more) {
      // The last photo loaded so far isn't the last one: load on rather than go back round to the first.
      const id = items[index].id;
      stepping = true;
      try {
        await more();
      } catch {
        return;
      } finally {
        stepping = false;
      }
      if (index !== null && items[index]?.id === id && index + 1 < items.length) index++;
      return;
    }
    // Going back round from the first only makes sense when everything is loaded.
    if (to < 0 && more) return;
    index = (to + items.length) % items.length;
  }

  function onkey(e: KeyboardEvent) {
    if (index === null) return;
    if (e.key === 'Escape') close();
    // A focused video uses the arrow keys to seek.
    if (e.target instanceof HTMLMediaElement) return;
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  }

  $effect(() => {
    document.body.style.overflow = item ? 'hidden' : '';
    return () => (document.body.style.overflow = '');
  });

  // The wall checks for new photos while one is open and puts them at the top, and a photo can be hidden or deleted.
  // The photo on screen stays on screen; one that's gone gives way to its neighbour.
  let shownId: string | null = null;
  $effect.pre(() => {
    const i = index;
    untrack(() => (shownId = i === null ? null : (items[i]?.id ?? null)));
  });
  $effect.pre(() => {
    const list = items;
    untrack(() => {
      if (index === null || !shownId || list[index]?.id === shownId) return;
      const at = list.findIndex((i) => i.id === shownId);
      index = at >= 0 ? at : list.length ? Math.min(index, list.length - 1) : null;
    });
  });

  // Back (the gesture, the button or the key) closes the photo rather than leaving the page, as on any phone gallery.
  // Opening adds one step to the browser's history, whichever photos are then looked through, and closing another
  // way takes it off again.
  let pushed = false;
  let goingBack = false;
  $effect(() => {
    const isOpen = index !== null;
    untrack(() => {
      if (isOpen && !pushed) {
        history.pushState({ ...(history.state ?? {}), photo: true }, '');
        pushed = true;
      } else if (!isOpen && pushed) {
        pushed = false;
        goingBack = true;
        history.back();
      }
    });
  });
  function onpopstate() {
    if (goingBack) {
      goingBack = false;
      // Another photo was opened before the step back landed, so the step it needs is put back.
      if (index !== null) {
        history.pushState({ ...(history.state ?? {}), photo: true }, '');
        pushed = true;
      }
      return;
    }
    if (pushed) {
      pushed = false;
      index = null;
    }
  }

  // Keyboard focus moves into the viewer while it's open and back to the photo it came from after.
  let before: HTMLElement | null = null;
  $effect(() => {
    if (!isOpen) return;
    untrack(() => {
      before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      tick().then(() => root?.focus({ preventScroll: true }));
    });
    return () => before?.focus({ preventScroll: true });
  });

  // The photos either side load while this one is looked at, so going on doesn't wait.
  $effect(() => {
    if (index === null || items.length < 2) return;
    for (const d of [1, -1]) {
      const n = items[(index + d + items.length) % items.length];
      if (n && !isVideo(n.mime)) new Image().src = n.full;
    }
  });

  /* Zoom. The viewer handles pinches, double taps and the mouse wheel itself, and the browser is kept from zooming the
     page, which left the viewer's own buttons off screen and turned every pan into a swipe to another photo. */
  let view = $state<View>({ scale: 1, x: 0, y: 0 });
  /** How far a one-finger drag at 1× has gone, so the photo follows the finger before it's let go. */
  let drag = $state({ x: 0, y: 0 });
  /** True while fingers are on the photo, when it moves with them rather than easing. */
  let live = $state(false);
  const zoomed = $derived(view.scale > 1.01);
  const canZoom = $derived(!!item && !isVideo(item.mime) && !mine);

  $effect(() => {
    void itemId;
    untrack(() => {
      view = { scale: 1, x: 0, y: 0 };
      drag = { x: 0, y: 0 };
    });
  });

  function settle(v: View) {
    if (!img || !stage) return;
    view = fit(v, { width: img.offsetWidth, height: img.offsetHeight }, { width: stage.clientWidth, height: stage.clientHeight });
  }

  /** A screen point measured from the photo's centre at 1×, as zoomAround wants it. */
  function fromCentre(x: number, y: number) {
    if (!img || !stage) return { x: 0, y: 0 };
    const r = stage.getBoundingClientRect();
    return { x: x - (r.left + img.offsetLeft + img.offsetWidth / 2), y: y - (r.top + img.offsetTop + img.offsetHeight / 2) };
  }

  type Gesture =
    | { kind: 'swipe' | 'tap'; x0: number; y0: number }
    | { kind: 'pan'; x0: number; y0: number; from: View }
    | { kind: 'pinch'; d0: number; m0: { x: number; y: number }; from: View };
  const pointers = new Map<number, { x: number; y: number }>();
  let gesture: Gesture | null = null;
  let lastTap = { t: 0, x: 0, y: 0 };

  const pair = () => {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  function down(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!canZoom) {
      // A video: only a swipe, and not one that starts on its controls along the bottom.
      const v = e.target instanceof HTMLVideoElement ? e.target.getBoundingClientRect() : null;
      if (e.pointerType === 'mouse' || (v && e.clientY > v.bottom - 72)) return;
    } else {
      try {
        stage?.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone; the window still hears it lift */
      }
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    live = true;
    if (pointers.size === 2 && canZoom) {
      const { d, m } = pair();
      gesture = { kind: 'pinch', d0: d, m0: m, from: { ...view } };
      drag = { x: 0, y: 0 };
    } else if (pointers.size === 1) {
      gesture = zoomed
        ? { kind: 'pan', x0: e.clientX, y0: e.clientY, from: { ...view } }
        : { kind: e.pointerType === 'mouse' ? 'tap' : 'swipe', x0: e.clientX, y0: e.clientY };
    } else {
      // A second finger on a video, or a third anywhere: not a swipe any more.
      gesture = null;
      drag = { x: 0, y: 0 };
    }
  }

  function move(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (gesture?.kind === 'pinch' && pointers.size >= 2) {
      const { d, m } = pair();
      const at = fromCentre(gesture.m0.x, gesture.m0.y);
      settle(zoomAround(gesture.from, (gesture.from.scale * d) / gesture.d0, at, { x: m.x - gesture.m0.x, y: m.y - gesture.m0.y }));
    } else if (gesture?.kind === 'pan') {
      settle({ ...gesture.from, x: gesture.from.x + e.clientX - gesture.x0, y: gesture.from.y + e.clientY - gesture.y0 });
    } else if (gesture?.kind === 'swipe') {
      drag = { x: e.clientX - gesture.x0, y: Math.max(0, e.clientY - gesture.y0) };
    }
  }

  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    const g = gesture;
    if (g?.kind === 'pinch') {
      // Lifting one finger of a pinch carries on as a pan with the other, never as a swipe to another photo.
      if (pointers.size === 1) {
        const [p] = [...pointers.values()];
        gesture = { kind: 'pan', x0: p.x, y0: p.y, from: { ...view } };
      } else gesture = null;
      if (view.scale < 1.05) view = { scale: 1, x: 0, y: 0 };
      return;
    }
    if (pointers.size) return;
    gesture = null;
    live = false;
    drag = { x: 0, y: 0 };
    if (!g || e.type === 'pointercancel') return;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (g.kind === 'swipe') {
      const s = swipeOf(dx, dy);
      if (s === 'close') return close();
      if (s) return void step(s === 'next' ? 1 : -1);
    }
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && canZoom) {
      const now = performance.now();
      if (now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
        lastTap.t = 0;
        if (zoomed) view = { scale: 1, x: 0, y: 0 };
        else settle(zoomAround(view, TAP_ZOOM, fromCentre(e.clientX, e.clientY)));
      } else {
        lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    }
  }

  // The wheel (or a trackpad pinch) zooms where the pointer is. Added by hand: it has to be able to stop the page zooming.
  $effect(() => {
    const el = stage;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!canZoom) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const scale = Math.min(MAX_ZOOM, view.scale * Math.exp((-e.deltaY * unit) / (e.ctrlKey ? 100 : 400)));
      if (scale <= 1.01) view = { scale: 1, x: 0, y: 0 };
      else settle(zoomAround(view, scale, fromCentre(e.clientX, e.clientY)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });
</script>

<!-- Moves and lifts are followed on the whole window: a finger can end up over the header, outside the photo. -->
<svelte:window onkeydown={onkey} {onpopstate} onpointermove={move} onpointerup={up} onpointercancel={up} />

{#if item}
  <div bind:this={root} class="lightbox" role="dialog" aria-modal="true" aria-label={item.name} tabindex="-1">
    <header>
      <span class="meta small">
        {#if item.uploader}<strong>{item.uploader}</strong>{' · '}{/if}{timeAgo(item.createdAt)}
      </span>
      <span class="spacer"></span>
      {#if onfavourite}
        {@const fav = !!isFavourite?.(item)}
        <button
          class="icon-btn"
          class:fav
          onclick={() => onfavourite(item)}
          aria-label={fav ? 'Remove from favourites' : 'Add to favourites'}
          aria-pressed={fav}
        >
          <Icon name={fav ? 'heartFilled' : 'heart'} />
        </button>
      {/if}
      {#if canDelete}
        <button class="icon-btn" onclick={() => ondelete!(item)} aria-label="Delete your upload"><Icon name="trash" /></button>
      {/if}
      {#if item.download}
        <a class="icon-btn" href={item.download} download={item.name} aria-label="Download"><Icon name="download" /></a>
      {/if}
      <button class="icon-btn" onclick={close} aria-label="Close"><Icon name="close" /></button>
    </header>

    <div
      bind:this={stage}
      class="stage"
      class:zoomable={canZoom}
      class:zoomed
      onpointerdown={down}
      role="presentation"
    >
      {#key item.id}
        {#if isVideo(item.mime)}
          <!-- svelte-ignore a11y_media_has_caption -->
          <video
            src={item.full}
            poster={item.thumb}
            controls
            playsinline
            autoplay
            class:live
            style:transform="translate({drag.x}px, {drag.y}px)"
          ></video>
        {:else}
          {#if mine}
            <p class="wait">
              {#if mine.gaveUp}This photo can’t be shown yet. Try again in a few minutes.{:else}<span class="spinner"></span> Preparing photo…{/if}
            </p>
          {/if}
          <img
            bind:this={img}
            class:retrying={!!mine}
            class:live
            src={retryUrl(item.full, mine?.n)}
            alt={item.name}
            draggable="false"
            style:transform="translate({view.x + drag.x}px, {view.y + drag.y}px) scale({view.scale})"
            onload={() => {
              if (retry?.id === item.id) retry = null;
            }}
            onerror={() => fullFailed(item.id)}
          />
        {/if}
      {/key}
    </div>

    {#if items.length > 1}
      <button class="nav prev" onclick={() => step(-1)} aria-label="Previous"><Icon name="left" size={26} /></button>
      <button class="nav next" onclick={() => step(1)} aria-label="Next"><Icon name="right" size={26} /></button>
    {/if}
  </div>
{/if}

<style>
  .lightbox {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgba(8, 8, 8, 0.97);
    color: #f2f0ec;
    display: grid;
    grid-template-rows: auto 1fr;
    animation: fade 0.2s ease both;
    /* Pinches and drags are the viewer's to handle; the page behind never zooms or scrolls from here. */
    touch-action: none;
    overscroll-behavior: contain;
    outline: none;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  header {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: max(12px, env(safe-area-inset-top)) 16px 12px;
  }
  .meta {
    color: #bdb9b2;
  }
  .meta strong {
    color: #f2f0ec;
    font-weight: 500;
  }
  .icon-btn {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 0;
    background: rgba(255, 255, 255, 0.08);
    color: inherit;
    cursor: pointer;
  }
  .icon-btn:hover {
    background: rgba(255, 255, 255, 0.16);
  }
  .icon-btn.fav {
    color: #ff6b6b;
  }
  .stage {
    position: relative;
    min-height: 0;
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
  }
  .stage.zoomable {
    cursor: zoom-in;
  }
  .stage.zoomed {
    cursor: grab;
  }
  .stage.zoomed:active {
    cursor: grabbing;
  }
  /* Pinned to the stage's edges and centred by margin: auto, so max-height has a fixed height to go by. In a grid
     cell it had none, and tall photos ran off the screen. */
  .stage img,
  .stage video {
    position: absolute;
    inset: 0 0 max(16px, env(safe-area-inset-bottom));
    margin: auto;
    max-width: 100%;
    max-height: calc(100% - max(16px, env(safe-area-inset-bottom)));
    object-fit: contain;
    animation: fade 0.25s ease both;
    transition: transform 0.22s ease;
  }
  .stage img.live,
  .stage video.live {
    transition: none;
  }
  .stage img.retrying {
    opacity: 0;
  }
  .wait {
    position: absolute;
    inset: 0;
    margin: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 24px;
    text-align: center;
    color: #bdb9b2;
  }
  .wait .spinner {
    width: 20px;
    height: 20px;
  }
  .nav {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 52px;
    height: 52px;
    border-radius: 50%;
    border: 0;
    background: rgba(255, 255, 255, 0.08);
    color: inherit;
    display: none;
    place-items: center;
    cursor: pointer;
  }
  .prev {
    left: 16px;
  }
  .next {
    right: 16px;
  }
  @media (hover: hover) {
    .nav {
      display: grid;
    }
  }
</style>
