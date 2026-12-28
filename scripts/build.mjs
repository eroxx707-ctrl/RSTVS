import { spawnSync } from 'child_process';
import path from 'path';

const fixPath = path.join(process.cwd(), 'scripts', 'exfat-readlink-fix.cjs').replace(/\\/g, '/');
const existingOpts = process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : '';
const env = {
    ...process.env,
    NODE_OPTIONS: `${existingOpts}--require ${fixPath}`,
};

const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
const res = spawnSync(process.execPath, [nextBin, 'build'], {
    stdio: 'inherit',
    env,
});

process.exit(res.status ?? 1);
