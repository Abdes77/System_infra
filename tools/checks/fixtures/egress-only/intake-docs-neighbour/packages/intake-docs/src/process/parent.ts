import { spawn } from 'node:child_process';

export const start = (entry: string) => spawn(process.execPath, [entry]);
