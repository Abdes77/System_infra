// `admin.advertising.plans.*` (Q41.1187): the plans of one tenant, their versions and what a launch would do.
import { adminProcedure } from '../meta.ts';
import {
  advertisingPlansEndInputSchema,
  advertisingPlansEndOutputSchema,
  advertisingPlansGetInputSchema,
  advertisingPlansGetOutputSchema,
  advertisingPlansLaunchInputSchema,
  advertisingPlansLaunchOutputSchema,
  advertisingPlansListInputSchema,
  advertisingPlansListOutputSchema,
  advertisingPlansPreviewInputSchema,
  advertisingPlansPreviewOutputSchema,
  advertisingPlansSaveInputSchema,
  advertisingPlansSaveOutputSchema,
} from './schemas.ts';

export const advertisingPlans = {
  list: adminProcedure('advertising.read')
    .input(advertisingPlansListInputSchema)
    .output(advertisingPlansListOutputSchema),
  get: adminProcedure('advertising.read')
    .input(advertisingPlansGetInputSchema)
    .output(advertisingPlansGetOutputSchema),
  /** Writes nothing. */
  preview: adminProcedure('advertising.read')
    .input(advertisingPlansPreviewInputSchema)
    .output(advertisingPlansPreviewOutputSchema),
  /** A plan with errors is saved too; it cannot be launched. */
  save: adminProcedure('advertising.manage')
    .input(advertisingPlansSaveInputSchema)
    .output(advertisingPlansSaveOutputSchema),
  launch: adminProcedure('advertising.manage')
    .input(advertisingPlansLaunchInputSchema)
    .output(advertisingPlansLaunchOutputSchema),
  end: adminProcedure('advertising.manage')
    .input(advertisingPlansEndInputSchema)
    .output(advertisingPlansEndOutputSchema),
};
