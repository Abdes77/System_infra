// The stylesheet of this app, compiled against the sources of the app and of every package it draws
// with: which ones, and how, is `packages/ui/tailwind.ts`.
import type { Plugin } from 'vite';
import { tailwindFor } from '../../packages/ui/tailwind';

export const tailwind = (): Plugin => tailwindFor(import.meta.dirname);
