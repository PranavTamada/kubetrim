const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const register = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const login = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

const pricing = z
  .object({
    cpuCoreHour: z.number().positive().max(10).optional(),
    memoryGibHour: z.number().positive().max(10).optional(),
  })
  .strict();

const clusterName = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(60)
  .regex(/^[\w .-]+$/, 'Use letters, numbers, spaces, dots, dashes or underscores');
const provider = z.enum(['aws', 'gcp', 'azure']);

const createCluster = z.object({
  name: clusterName,
  provider: provider.default('aws'),
  pricing: pricing.optional(),
});

// Built separately (not createCluster.partial()): a default would survive .partial() and
// silently reset the provider to "aws" on every rename.
const updateCluster = z
  .object({
    name: clusterName.optional(),
    provider: provider.optional(),
    pricing: pricing.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

const analyze = z
  .object({
    cpuHeadroom: z.number().min(1).max(3).optional(),
    memoryHeadroom: z.number().min(1).max(3).optional(),
    memoryLimitHeadroom: z.number().min(1).max(3).optional(),
  })
  .strict();

const simulate = z
  .object({
    analysisId: objectId.optional(),
    nodeTypes: z.array(z.string().min(1)).min(1).max(10).optional(),
  })
  .strict();

const usageQuery = z.object({
  workload: z
    .string()
    .min(3)
    .regex(/^[^/]+\/[^/]+$/, 'Expected "namespace/name"'),
  container: z.string().min(1).optional(),
  bucket: z.enum(['hour', 'day']).default('hour'),
});

const exportQuery = z.object({
  analysisId: objectId.optional(),
  statuses: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()) : undefined))
    .pipe(z.array(z.enum(['at-risk', 'oversized', 'unset', 'right-sized'])).optional()),
});

const idParams = z.object({ id: objectId });
const analysisParams = z.object({ id: objectId, analysisId: objectId });

module.exports = {
  register,
  login,
  createCluster,
  updateCluster,
  analyze,
  simulate,
  usageQuery,
  exportQuery,
  idParams,
  analysisParams,
};
