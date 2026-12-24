import classNames from 'classnames'
import { defineMessages, FormattedMessage } from 'react-intl'
import { useAppSelector } from '../../app/store'
import styles from './save-status.module.css'

const messages = defineMessages({
  unsaved: {
    id: 'gui.save.status.unsaved',
    defaultMessage: 'Not saved',
    description: 'Status of a project never saved',
  },
  changed: {
    id: 'gui.save.status.changed',
    defaultMessage: 'Unsaved changes',
    description: 'Status of a saved project changed since',
  },
  saving: { id: 'gui.save.status.saving', defaultMessage: 'Saving…', description: 'Status while a project is saved' },
  cloud: {
    id: 'gui.save.status.cloud',
    defaultMessage: 'Saved to the cloud',
    description: 'Status of a project saved in the cloud',
  },
  computer: {
    id: 'gui.save.status.computer',
    defaultMessage: 'Saved on this computer',
    description: 'Status of a project saved in a file',
  },
  failed: {
    id: 'gui.save.status.failed',
    defaultMessage: 'Couldn’t save',
    description: 'Status after a save failed',
  },
  offline: {
    id: 'gui.save.status.offline',
    defaultMessage: 'Not in the cloud yet',
    description: 'Status after saving to the cloud failed for want of a network',
  },
})

/**
 * Where the open project stands: saved (and where), changed since, being saved, or not saved.
 * @returns The status, beside the project's title.
 */
const SaveStatus = () => {
  const { location, phase } = useAppSelector((state) => state.scratchGui.saveState)
  const changed = useAppSelector((state) => state.scratchGui.projectChanged)

  let status: keyof typeof messages
  if (phase !== 'idle') status = phase
  else if (!location) status = 'unsaved'
  else status = changed ? 'changed' : location

  return (
    <span
      className={classNames(styles.status, {
        [styles.saved]: status === 'cloud' || status === 'computer',
        [styles.error]: status === 'failed' || status === 'offline',
      })}
      role="status"
    >
      <FormattedMessage {...messages[status]} />
    </span>
  )
}

export default SaveStatus
