import { platformApi } from '@erp/db';

export const raw = () => platformApi().template_version('00000000-0000-7000-8000-000000000000', 1);
