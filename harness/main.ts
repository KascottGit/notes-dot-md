/**
 * The signed-in app on an in-memory Drive with sample notes, for looking at
 * UI changes without Google. Never part of the built app.
 */
import '../src/app.css';
import '@fontsource-variable/source-serif-4/opsz.css';
import '@fontsource-variable/source-serif-4/opsz-italic.css';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import { mount } from 'svelte';
import Harness from './Harness.svelte';

export default mount(Harness, { target: document.getElementById('app')! });
