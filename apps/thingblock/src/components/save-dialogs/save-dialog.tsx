import classNames from 'classnames'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import styles from './save-dialogs.module.css'

export interface DialogButton {
  label: ReactNode
  onClick: () => void
  /** `primary` is the default answer; `danger` loses something. */
  look?: 'primary' | 'danger'
}

/**
 * A modal question. It is a native modal dialog, in the browser's top layer, so that it can be answered even while the
 * shell has its own box over the page, asking to save.
 * @param props - React props.
 * @param props.title - The question.
 * @param props.children - What goes between the title and the buttons.
 * @param props.aside - A button on the left, apart from the others.
 * @param props.buttons - The buttons on the right, the default one last.
 * @param props.onCancel - Escape.
 * @returns The dialog, open.
 */
const SaveDialog = ({
  title,
  children,
  aside,
  buttons,
  onCancel,
}: {
  title: ReactNode
  children?: ReactNode
  aside?: DialogButton
  buttons: DialogButton[]
  onCancel: () => void
}) => {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    // jsdom has no showModal
    if (dialog?.showModal) dialog.showModal()
    else dialog?.setAttribute('open', '')
  }, [])

  const button = ({ label, onClick, look }: DialogButton, index: number) => (
    <button
      key={index}
      className={classNames(styles.button, {
        [styles.primary]: look === 'primary',
        [styles.danger]: look === 'danger',
      })}
      type="button"
      onClick={onClick}
    >
      {label}
    </button>
  )

  return (
    <dialog
      aria-labelledby={titleId}
      className={styles.dialog}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      // Keys typed here are not for the project or the menus
      onKeyDown={(event) => event.stopPropagation()}
    >
      <h2 className={styles.title} id={titleId}>
        {title}
      </h2>
      {children}
      <div className={styles.buttons}>
        {aside ? button(aside, -1) : null}
        <span className={styles.spacer} />
        {buttons.map(button)}
      </div>
    </dialog>
  )
}

export default SaveDialog
