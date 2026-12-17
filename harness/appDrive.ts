/** Stands in for src/drive/appDrive.ts (see vite.config.ts): the fake Drive with sample files. */
import { fakeDrive } from '../src/drive/fakeDrive';
import { sampleFiles } from './sample';

const empty = new URLSearchParams(window.location.search).has('empty');

export const { drive } = fakeDrive(empty ? [] : sampleFiles);
