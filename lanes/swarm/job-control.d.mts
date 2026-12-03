interface Job { id: string; dir: string; edge: boolean }
export function edgeRunnable(spec: { topology: string; judge: { tier: string }; members: { kind: string; provider?: string }[] }): boolean;
export function reserveJob(root: string, room: string, edge: boolean): Job;
export function roomJobs(root: string, room: string): Job[];
export function claimJob(job: Job): void;
export function finishJob(job: Job, code: number): void;
export function cancelJob(job: Job): number;
export function isCancelled(job: Job): boolean;
export function isFinished(job: Job): boolean;
