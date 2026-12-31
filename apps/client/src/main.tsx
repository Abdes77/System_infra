import '@erp/ui/styles.css';
import { mountClientApp } from './app';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

await mountClientApp({ root });
