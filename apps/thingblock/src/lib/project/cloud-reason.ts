/** Why the cloud is locked, in the words the save dialog and the File menu share. */
import { defineMessages, type MessageDescriptor } from 'react-intl'
import type { CloudReason } from './cloud-bridge'

const messages = defineMessages({
  offline: { id: 'gui.save.reason.offline', defaultMessage: 'No network', description: 'Why the cloud is locked' },
  student: {
    id: 'gui.save.reason.student',
    defaultMessage: 'Not yet for student accounts',
    description: 'Why the cloud is locked',
  },
  signed_out: {
    id: 'gui.save.reason.signedOut',
    defaultMessage: 'Session expired',
    description: 'Why the cloud is locked',
  },
  other_account: {
    id: 'gui.save.reason.otherAccount',
    defaultMessage: 'Signed in as another account',
    description: 'Why the cloud is locked',
  },
  unavailable: {
    id: 'gui.save.reason.unavailable',
    defaultMessage: 'Not available yet',
    description: 'Why the cloud is locked',
  },
})

/**
 * @param reason - Why the cloud is locked.
 * @returns The text for it.
 */
export const cloudReasonMessage = (reason: CloudReason | null): MessageDescriptor =>
  reason === 'offline' || reason === 'student' || reason === 'signed_out' || reason === 'other_account'
    ? messages[reason]
    : messages.unavailable
