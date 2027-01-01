import { z } from 'zod';
import { portableLayout, settingsSchema, type RenderSettings } from './index.ts';

export const feedbackInput = z.strictObject({
  category: z.enum(['layout', 'images', 'speed', 'workflow', 'feature', 'other']),
  message: z.string().trim().min(3).max(1200),
  renderId: z
    .string()
    .regex(/^[\w-]{1,100}$/)
    .optional(),
  sheet: z.number().int().positive().max(100000).optional(),
  relatedId: z
    .string()
    .regex(/^[\w-]{1,100}$/)
    .optional(),
});
export const saveLayoutInput = z.strictObject({
  name: z.string().trim().min(1).max(64),
  status: z.enum(['trial', 'tested', 'avoid']).default('trial'),
  note: z.string().trim().max(320).default(''),
  revision: z.number().int().positive().optional(),
  settings: z.lazy(() => settingsSchema),
});
export interface LayoutRecord {
  id: string;
  name: string;
  status: 'trial' | 'tested' | 'avoid';
  note: string;
  revision: number;
  settings: ReturnType<typeof portableLayout>;
  updatedAt: string;
}
export function layoutRecord(input: unknown, id: string, old?: LayoutRecord): LayoutRecord {
  const { settings, revision, ...fields } = saveLayoutInput.parse(input);
  if (settings.mode !== 'book') throw new Error('Save a Rich layout.');
  if (revision !== old?.revision) throw new Error('This layout has changed. Refresh the list and try again.');
  return {
    id,
    ...fields,
    settings: portableLayout(settings),
    revision: (revision || 0) + 1,
    updatedAt: new Date().toISOString(),
  };
}
export function useLayout(base: RenderSettings, layout: LayoutRecord) {
  return settingsSchema.parse({
    ...base,
    ...portableLayout(settingsSchema.parse(layout.settings)),
    pdf: base.pdf,
  });
}
export type FeedbackInput = z.infer<typeof feedbackInput>;
export type FeedbackRecord = FeedbackInput & {
  id: string;
  createdAt: string;
  occurrences: number;
  updatedAt: string;
  status: 'open' | 'resolved';
};
