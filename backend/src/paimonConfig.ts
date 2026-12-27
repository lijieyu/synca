import { z } from 'zod';
import { approvedOwner, approvedRecipient } from './paimonProtocol.js';

const mailbox = z.email().max(254);
export function paimonConfig() {
    if (process.env.SYNCA_PAIMON_ENABLED !== 'true' || !process.env.SYNCA_RELEASE?.trim()) return null;
    const owner = approvedOwner();
    const from = process.env.SYNCA_PAIMON_FROM, to = approvedRecipient();
    if (!owner || !from || !to || from !== process.env.ALIYUN_DM_ACCOUNT_NAME ||
        !mailbox.safeParse(from).success || !mailbox.safeParse(to).success || from.toLowerCase() === to.toLowerCase()) return null;
    return { owner, from, to, tasksEnabled: process.env.SYNCA_PAIMON_TASKS_ENABLED === 'true' };
}
