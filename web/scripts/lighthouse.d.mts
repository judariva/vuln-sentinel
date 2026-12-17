export declare function selectScreens(value?: string): { slug: string; path: string }[];
export declare const THRESHOLDS: Record<"mobile" | "desktop", Record<string, number>>;
export declare const BENCHMARK_REF: number;
export declare function cpuSlowdown(profile: string, benchmarkIndex: number): number;
export declare function median(xs: number[]): number;
