<script lang="ts">
  import { onMount } from 'svelte';
  import Wordmark from '../components/Wordmark.svelte';
  import { adminApi, owner, session } from '../lib/api';
  import { formatDate, plural } from '../lib/format';
  import { go } from '../lib/router.svelte';
  import { saved } from '../lib/saved.svelte';
  import { shareChoices, shared, type ShareChoice } from '../lib/shared';

  // Opened by the service worker after photos were shared to SnapWall from another app. They wait on this device
  // until the guest picks the event, whose wall then takes them into its uploads.

  /** How many files are waiting, or null while that's being looked up. */
  let count = $state<number | null>(null);
  let choices = $state<ShareChoice[]>([]);
  let busy = $state<string | null>(null);
  let error = $state('');

  onMount(async () => {
    const [pending, me] = await Promise.all([shared.pending(), session.get() ? owner.me().catch(() => null) : null]);
    choices = shareChoices(saved.list, me?.events ?? []);
    count = pending?.files.length ?? 0;
    // Most guests only ever open one event, so there's nothing to ask.
    if (count && choices.length === 1) choose(choices[0]);
  });

  async function choose(c: ShareChoice) {
    busy = c.id;
    error = '';
    try {
      const token = 'guestToken' in c ? c.guestToken : (await adminApi(c.eventId, c.adminToken).get()).guestToken;
      await shared.sendTo(token);
      go(`e/${token}`, { replace: true });
    } catch {
      error = 'Couldn’t open that event. Check your connection and try again.';
      busy = null;
    }
  }

  async function cancel() {
    await shared.clear();
    go('', { replace: true });
  }
</script>

{#if count === null || (busy && choices.length === 1)}
  <div class="center-screen"><div class="spinner"></div></div>
{:else if !count}
  <div class="center-screen">
    <div class="stack narrow" style="--gap: 16px">
      <h1 class="title">Nothing to add</h1>
      <p class="lede" style="margin-inline: auto">The shared photos didn’t come through. Try sharing them again.</p>
      <div><a class="btn" href="#/">Open SnapWall</a></div>
    </div>
  </div>
{:else}
  <div class="page">
    <header class="top row"><Wordmark /></header>

    <section class="head stack rise" style="--gap: 8px">
      <p class="eyebrow">{plural(count, 'file')} shared</p>
      <h1 class="title">
        {#if !choices.length}No events on this phone yet{:else if count === 1}Which event is it for?{:else}Which event are they for?{/if}
      </h1>
    </section>

    {#if choices.length}
      {#if error}<p class="error-text" role="alert">{error}</p>{/if}
      <ul class="events">
        {#each choices as c (c.id)}
          <li>
            <button class="event" disabled={!!busy} onclick={() => choose(c)}>
              <span class="name">{c.name}</span>
              <span class="meta muted small">{c.date ? formatDate(c.date) : 'No date'}</span>
              {#if busy === c.id}<span class="pill">Opening…</span>{/if}
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="lede">Open the event’s link or scan its QR code on this phone first, then share your photos again.</p>
    {/if}

    <footer class="foot row">
      <button class="link" onclick={cancel}>Cancel</button>
    </footer>
  </div>
{/if}

<style>
  .top {
    padding: 24px 0;
  }
  .head {
    padding: 40px 0 32px;
  }
  .error-text {
    margin: 0 0 16px;
  }
  .events {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--line);
  }
  .events li {
    border-bottom: 1px solid var(--line);
  }
  .event {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 16px;
    padding: 22px 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: padding 0.2s ease;
  }
  .event:hover:not(:disabled) {
    padding-left: 8px;
  }
  .event:disabled {
    cursor: default;
  }
  .name {
    overflow-wrap: anywhere;
    font-family: var(--serif);
    font-size: 28px;
    line-height: 1.1;
  }
  .meta {
    grid-column: 1;
  }
  .event .pill {
    grid-column: 2;
    grid-row: 1 / span 2;
    align-self: center;
  }
  .foot {
    padding: 32px 0 48px;
    border-top: 1px solid var(--line);
    margin-top: 48px;
  }
</style>
