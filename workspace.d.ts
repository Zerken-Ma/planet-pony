// Contracts between the legacy shell and the checked ES modules.
declare const token: string;
interface Window { workspaceReady?: boolean; }
declare function verifySession(): Promise<void>;
declare function workAPI<T>(path: string, data: Record<string, unknown>): Promise<T>;
