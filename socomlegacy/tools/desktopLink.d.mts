// The types of `desktopLink.mjs` for the tools' typecheck and tests.
export interface LinkPaths { node: string; launch: string; root: string }
export interface LockPackage { version?: string; link?: boolean; optional?: boolean; devOptional?: boolean; peer?: boolean }
export interface Lockfile { packages?: Record<string, LockPackage> }
export declare const LINK_NAME: string;
export declare function windowsShortcut(paths: LinkPaths, desktop: string | null): { env: Record<string, string>; script: string };
export declare function macCommand(paths: LinkPaths): string;
export declare function linuxEntry(paths: LinkPaths): string;
export declare function installNeeded(lock: Lockfile, installed: Lockfile | null): boolean;
export declare function serverOn(url: string, get?: (url: string, init: RequestInit) => Promise<Response>): Promise<'ours' | 'other' | 'none'>;
