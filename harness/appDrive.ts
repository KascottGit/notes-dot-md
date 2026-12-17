/** Stands in for src/drive/appDrive.ts (see vite.config.ts): the fake Drive with sample files. */
import { createDriveClient } from '../src/drive/client';
import { fakeDrive } from '../src/drive/fakeDrive';
import { sampleFiles } from './sample';

const params = new URLSearchParams(window.location.search);
const fake = fakeDrive(params.has('empty') ? [] : sampleFiles);

/** `?loading`: note texts never arrive, to look at the placeholders. */
const stalled: typeof fetch = (input, init) =>
  String(input).includes('alt=media') ? new Promise(() => {}) : fake.fetch(input, init);

export const drive = params.has('loading')
  ? createDriveClient({ getToken: async () => 'token', invalidate: () => {} }, stalled)
  : fake.drive;
