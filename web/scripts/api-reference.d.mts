import type { Plugin } from "vite";
import type { Reference } from "../src/lib/apiReference";

export function hash(text: string): string;
export function thumbprint(key: { crv: string; kty: string; x: string; y: string }): string;
export function readSpec(): { paths: Record<string, Record<string, { operationId: string; responses: Record<string, unknown> }>> };
export function documentKey(ref: string): string;
export function buildModel(input?: { spec?: unknown; catalog?: unknown; examples?: unknown }): {
  model: Reference;
  sources: Record<string, string>;
  fieldKeys: string[];
};
export function apiReference(): Plugin;
