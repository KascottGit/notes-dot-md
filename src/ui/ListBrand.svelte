<!-- The app name and the account menu, at the top of the note list. -->
<script lang="ts">
  import type { Account } from '../drive/account';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';
  import Menu from './Menu.svelte';
  import type { IconName } from './icons';

  interface Props {
    account: Account | null;
    /** Open Recently deleted. */
    onDeleted: () => void;
    onSignOut: () => void;
    /** Dev builds only: drop the access token to test renewal. */
    onExpireToken?: (() => void) | undefined;
  }

  let { account, onDeleted, onSignOut, onExpireToken }: Props = $props();

  interface AccountItem {
    id: string;
    label: string;
    group?: string;
    icon: IconName;
    run: () => void;
  }

  /** Under the signed-in address as the menu's heading. */
  const items = $derived.by(() => {
    const group = account?.emailAddress || undefined;
    const list: AccountItem[] = [
      { id: 'deleted', label: 'Recently deleted', group, icon: 'deleted', run: onDeleted },
    ];
    if (onExpireToken) {
      list.push({
        id: 'expire',
        label: 'Expire token (dev)',
        group,
        icon: 'expire',
        run: onExpireToken,
      });
    }
    list.push({ id: 'signout', label: 'Sign out', group, icon: 'logout', run: onSignOut });
    return list;
  });

  let open = $state(false);
  let button = $state<HTMLElement>();
</script>

<div class="brand">
  <span class="app">notes.md</span>
  {#if import.meta.env.DEV}<span class="dev">dev</span>{/if}
  <span class="account" bind:this={button}>
    <IconButton
      icon="account"
      label="Account"
      title={account ? `Account (${account.emailAddress})` : 'Account'}
      onclick={() => (open = !open)}
    />
  </span>
  {#if open}
    <Menu
      {items}
      label="Account"
      anchor={button}
      onSelect={(item) => item.run()}
      onClose={() => (open = false)}
    >
      {#snippet item(it)}
        <span class="item"><Icon name={it.icon} />{it.label}</span>
      {/snippet}
    </Menu>
  {/if}
</div>

<style>
  .brand {
    position: relative;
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

  .account {
    display: inline-flex;
    margin-left: auto;
  }

  .item {
    display: inline-flex;
    align-items: center;
    gap: 12px;
  }

  /* Keep the width while the list slides closed (Workspace), so nothing reflows. */
  @media (min-width: 900px) {
    .brand {
      min-width: clamp(300px, 36vw, 520px);
    }
  }
</style>
