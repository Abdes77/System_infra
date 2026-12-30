// The staff's own workspace: the client app with the staff workspace's blocks beside the standard
// ones (docs/design/part-19.md 2.35). This folder only puts the two together: a staff block is
// written in `packages/blocks-staff/src/workspace`, never here.
import '@erp/ui/styles.css';
import { registerWorkspaceBlocks } from '@erp/blocks-staff/workspace';
import { mountClientApp } from '@erp/client/app';
import { STAFF_WORKSPACE_MARKER } from './marker';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
root.dataset.origin = STAFF_WORKSPACE_MARKER;

await mountClientApp({ root, register: registerWorkspaceBlocks, kind: 'workspace' });
