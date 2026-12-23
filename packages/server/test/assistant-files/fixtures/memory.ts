// Run as a process of its own by pictures.test.ts: cuts the whole hostile set and writes how much
// the resident memory of the process grew.
import { cutPicture } from '../../../src/assistant/files/pictures.ts';
import { hostilePictures } from '../hostile.ts';

const before = process.memoryUsage().rss;
let count = 0;
for (const { bytes } of hostilePictures()) {
  cutPicture(bytes);
  count++;
}
const peak = process.resourceUsage().maxRSS * 1024;
process.stdout.write(JSON.stringify({ count, grown: peak - before }));
