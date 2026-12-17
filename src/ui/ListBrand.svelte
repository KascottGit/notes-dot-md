<!-- The app name and account, at the top of the note list. -->
<script lang="ts">
  import type { Account } from '../drive/account';
  import IconButton from './IconButton.svelte';

  interface Props {
    account: Account | null;
    /** Open Recently deleted. */
    onDeleted: () => void;
    onSignOut: () => void;
    /** Dev builds only: drop the access token to test renewal. */
    onExpireToken?: (() => void) | undefined;
  }

  let { account, onDeleted, onSignOut, onExpireToken }: Props = $props();
</script>

<div class="brand">
  <span class="app">notes.md</span>
  {#if import.meta.env.DEV}<span class="dev">dev</span>{/if}
  <span class="email" title={account?.emailAddress}>{account?.emailAddress ?? ''}</span>
  {#if onExpireToken}
    <IconButton icon="expire" label="Expire token (dev)" onclick={onExpireToken} />
  {/if}
  <IconButton
    icon="deleted"
    label="Recently deleted"
    title="Recently deleted notes"
    onclick={onDeleted}
  />
  <IconButton
    icon="logout"
    label="Sign out"
    title={account ? `Sign out (${account.emailAddress})` : 'Sign out'}
    onclick={onSignOut}
  />
</div>

<style>
  .brand {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 52px;
    padding: 4px 4px 0 16px;
  }

  /* The name in the note text's serif, like the icon. */
  .app {
    font-family: var(--font-body);
    font-size: 1.1875rem;
    font-weight: 600;
  }

  .dev {
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--bg-muted);
    color: var(--text-muted);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
  }

  .email {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 0.8125rem;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Keep the width while the list slides closed (Workspace), so nothing reflows. */
  @media (min-width: 900px) {
    .brand {
      min-width: clamp(300px, 36vw, 520px);
    }
  }
</style>
