import { defineMessages, FormattedMessage, useIntl } from 'react-intl'
import { useShellDevices } from '../../hooks/use-shell-devices'
import styles from './device-notices.module.css'

const messages = defineMessages({
  board: {
    id: 'gui.devices.boardProject',
    defaultMessage: 'Device blocks run on the computer, they are not uploaded to the board.',
    description: 'Line shown when a project with device blocks is on a board',
  },
  noBoard: {
    id: 'gui.devices.noBoard',
    defaultMessage: 'Run without a board',
    description: 'Button that leaves the selected board, so that the device blocks can run',
  },
  moved: {
    id: 'gui.devices.moved',
    defaultMessage: 'The location or account changed. Run the program again.',
    description: 'Line shown when the location or account of the devices changed while a program ran',
  },
  noAnswer: {
    id: 'gui.devices.noAnswer',
    defaultMessage: '{name} did not answer.',
    description: 'Line shown when a real device did not answer a block; name is the device',
  },
  retry: {
    id: 'gui.devices.retry',
    defaultMessage: 'Retry',
    description: 'Button that sends the command again to a device that did not answer',
  },
  foreign: {
    id: 'gui.devices.foreign',
    defaultMessage: 'Devices in this project are no longer in the account.',
    description: 'Line shown when blocks name devices the signed-in account does not have',
  },
  choose: {
    id: 'gui.devices.choose',
    defaultMessage: 'Choose devices',
    description: 'Button that goes to the first block naming a device the account does not have',
  },
})

/**
 * The lines at the bottom of the workspace about real devices, in the ThingEdu shell: one for each device that did not
 * answer, and one when the project names devices the account does not have. It also runs the connection to the shell's devices.
 * @param props - React props.
 * @param props.className - An extra class, to place the lines.
 * @returns The lines, or nothing.
 */
const DeviceNotices = ({ className }: { className?: string }) => {
  const intl = useIntl()
  const { silent, foreign, moved, unrunnable, retry, chooseForeign, leaveBoard } = useShellDevices()

  if (silent.length === 0 && !foreign && !unrunnable && !moved) return null

  return (
    <div className={className}>
      <div aria-live="polite" className={styles.notices} role="status">
        {moved ? (
          <div className={styles.notice}>
            <span>
              <FormattedMessage {...messages.moved} />
            </span>
          </div>
        ) : null}
        {unrunnable ? (
          <div className={styles.notice}>
            <span>
              <FormattedMessage {...messages.board} />
            </span>
            <button className={styles.action} type="button" onClick={leaveBoard}>
              <FormattedMessage {...messages.noBoard} />
            </button>
          </div>
        ) : null}
        {silent.map(({ deviceId, name }) => (
          <div key={deviceId} className={styles.notice}>
            <span>{intl.formatMessage(messages.noAnswer, { name })}</span>
            <button className={styles.action} type="button" onClick={() => retry(deviceId)}>
              <FormattedMessage {...messages.retry} />
            </button>
          </div>
        ))}
        {foreign ? (
          <div className={styles.notice}>
            <span>
              <FormattedMessage {...messages.foreign} />
            </span>
            <button className={styles.action} type="button" onClick={chooseForeign}>
              <FormattedMessage {...messages.choose} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default DeviceNotices
