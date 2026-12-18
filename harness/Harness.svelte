<!-- The same shell as App.svelte, without the sign-in. -->
<script lang="ts">
  import Workspace from '../src/ui/Workspace.svelte';

  const account = { displayName: 'Sample User', emailAddress: 'sample.user@example.com' };
</script>

<div class="shell">
  <Workspace {account} onSignOut={() => {}} />
</div>

<style>
  .shell {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
</style>
