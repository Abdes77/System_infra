const { execFile } = require('child_process');

export const run = (cmd: string) => execFile('curl', [cmd]);
