import classNames from 'classnames'
import { useState } from 'react'
import { defineMessages, type MessageDescriptor, useIntl } from 'react-intl'
import { useAppSelector, useAppStore } from '../../app/store'
import { useCloudProjects } from '../../hooks/use-cloud-projects'
import { useVm } from '../../hooks/use-vm'
import type { CloudReason } from '../../lib/project/cloud-bridge'
import { projectSaver } from '../../lib/project/project-saver'
import type { SaveDialog as Question } from '../../reducers/save-state'
import Input from '../input/input'
import SaveDialog, { type DialogButton } from './save-dialog'
import styles from './save-dialogs.module.css'

const m = defineMessages({
  saveTitle: { id: 'gui.save.title', defaultMessage: 'Save project', description: 'Heading of the save dialog' },
  name: { id: 'gui.save.name', defaultMessage: 'Project name', description: 'Label of the project name field' },
  cloud: { id: 'gui.save.cloud', defaultMessage: 'Cloud', description: 'Save to the cloud' },
  computer: { id: 'gui.save.computer', defaultMessage: 'This computer', description: 'Save to a file' },
  computerHint: { id: 'gui.save.computerHint', defaultMessage: '.tb file', description: 'Under "This computer"' },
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
  save: { id: 'gui.save.save', defaultMessage: 'Save', description: 'Button that saves' },
  cancel: { id: 'gui.save.cancel', defaultMessage: 'Cancel', description: 'Button that closes a dialog' },
  toComputer: {
    id: 'gui.save.toComputer',
    defaultMessage: 'Save to computer',
    description: 'Button that saves to a file instead of the cloud',
  },
  unsavedTitle: { id: 'gui.save.unsaved.title', defaultMessage: 'Save changes?', description: 'Heading' },
  dontSave: { id: 'gui.save.unsaved.discard', defaultMessage: 'Don’t save', description: 'Discards the changes' },
  inCloud: { id: 'gui.save.unsaved.cloud', defaultMessage: '“{title}” · cloud', description: 'Which project' },
  inFile: { id: 'gui.save.unsaved.computer', defaultMessage: '“{title}” · computer', description: 'Which project' },
  never: { id: 'gui.save.unsaved.never', defaultMessage: '“{title}”', description: 'Which project' },
  conflictTitle: {
    id: 'gui.save.conflict.title',
    defaultMessage: 'Changed on another computer',
    description: 'Heading: the cloud holds a newer version',
  },
  conflictAt: {
    id: 'gui.save.conflict.at',
    defaultMessage: 'The cloud has a newer version ({time}).',
    description: 'When the newer version was saved',
  },
  conflictText: {
    id: 'gui.save.conflict.text',
    defaultMessage: 'The cloud has a newer version.',
    description: 'The cloud holds a newer version',
  },
  overwrite: { id: 'gui.save.conflict.overwrite', defaultMessage: 'Overwrite', description: 'Replaces the version' },
  asNew: { id: 'gui.save.asNew', defaultMessage: 'Save as new project', description: 'Button' },
  fullTitle: { id: 'gui.save.full.title', defaultMessage: 'The cloud is full', description: 'Heading' },
  fullText: {
    id: 'gui.save.full.text',
    defaultMessage: 'You have {count} projects. Delete some or save to this computer.',
    description: 'The account has as many cloud projects as it may',
  },
  myProjects: { id: 'gui.save.full.list', defaultMessage: 'My projects', description: 'Goes to the list' },
  expiredTitle: { id: 'gui.save.expired.title', defaultMessage: 'Session expired', description: 'Heading' },
  expiredText: {
    id: 'gui.save.expired.text',
    defaultMessage: 'Sign in again to save to the cloud.',
    description: 'The session ended',
  },
  signIn: { id: 'gui.save.expired.signIn', defaultMessage: 'Sign in', description: 'Button' },
  tooLargeTitle: { id: 'gui.save.tooLarge.title', defaultMessage: 'Project too large', description: 'Heading' },
  tooLargeText: {
    id: 'gui.save.tooLarge.text',
    defaultMessage: 'The cloud takes up to 5 MB.',
    description: 'The project is over the cloud’s size limit',
  },
  deletedTitle: {
    id: 'gui.save.deleted.title',
    defaultMessage: 'Deleted on another computer',
    description: 'Heading: the cloud project is gone',
  },
  otherTitle: { id: 'gui.save.otherAccount.title', defaultMessage: 'Account changed', description: 'Heading' },
  otherText: {
    id: 'gui.save.otherAccount.text',
    defaultMessage: 'This project belongs to another account.',
    description: 'Someone else signed in since the project was opened',
  },
  notAllowedTitle: {
    id: 'gui.save.notAllowed.title',
    defaultMessage: 'The cloud isn’t available yet',
    description: 'Heading: this account may not save to the cloud',
  },
  banner: {
    id: 'gui.save.failed',
    defaultMessage: 'Couldn’t save to the cloud.',
    description: 'Line shown after a save to the cloud failed',
  },
  retry: { id: 'gui.save.retry', defaultMessage: 'Retry', description: 'Tries saving again' },
})

const reasonMessage = (reason: CloudReason | null): MessageDescriptor =>
  reason === 'offline' || reason === 'student' || reason === 'signed_out' || reason === 'other_account'
    ? m[reason]
    : m.unavailable

type Answer = (choice: string | null, title?: string) => void

// The first save: the project's name, and the cloud or this computer
const WhereDialog = ({ question, answer }: { question: Question & { kind: 'save' }; answer: Answer }) => {
  const intl = useIntl()
  const { cloud } = question
  const [title, setTitle] = useState(question.title)
  const [where, setWhere] = useState(cloud.canSave ? 'cloud' : 'computer')
  const place = (value: 'cloud' | 'computer', name: string, hint: string, disabled = false) => (
    <button
      aria-checked={where === value}
      className={classNames(styles.place, { [styles.chosen]: where === value })}
      disabled={disabled}
      role="radio"
      type="button"
      onClick={() => setWhere(value)}
    >
      <span className={styles.placeName}>{name}</span>
      <span className={styles.hint}>{hint}</span>
    </button>
  )

  return (
    <SaveDialog
      buttons={[
        { label: intl.formatMessage(m.cancel), onClick: () => answer(null) },
        { label: intl.formatMessage(m.save), onClick: () => answer(where, title), look: 'primary' },
      ]}
      title={intl.formatMessage(m.saveTitle)}
      onCancel={() => answer(null)}
    >
      <label className={styles.field}>
        <span className={styles.hint}>{intl.formatMessage(m.name)}</span>
        <Input maxLength={100} type="text" value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <div className={styles.places} role="radiogroup">
        {place(
          'cloud',
          intl.formatMessage(m.cloud),
          cloud.canSave ? (cloud.accountLabel ?? '') : intl.formatMessage(reasonMessage(cloud.reason)),
          !cloud.canSave,
        )}
        {place('computer', intl.formatMessage(m.computer), intl.formatMessage(m.computerHint))}
      </div>
    </SaveDialog>
  )
}

const QuestionDialog = ({ question, answer }: { question: Question; answer: Answer }) => {
  const intl = useIntl()
  const t = (message: MessageDescriptor, values?: Record<string, string | number>) =>
    intl.formatMessage(message, values)
  const cancel: DialogButton = { label: t(m.cancel), onClick: () => answer(null) }
  const choose = (message: MessageDescriptor, choice: string, look?: DialogButton['look']): DialogButton => ({
    label: t(message),
    onClick: () => answer(choice),
    look,
  })
  const computer = choose(m.toComputer, 'computer')

  let title: MessageDescriptor
  let text: string | null = null
  let aside: DialogButton | undefined
  let buttons: DialogButton[]
  switch (question.kind) {
    case 'save':
      return <WhereDialog answer={answer} question={question} />
    case 'unsaved': {
      const where = question.location === 'cloud' ? m.inCloud : question.location === 'computer' ? m.inFile : m.never
      title = m.unsavedTitle
      text = t(where, { title: question.title })
      aside = choose(m.dontSave, 'discard', 'danger')
      buttons = [cancel, choose(m.save, 'save', 'primary')]
      break
    }
    case 'conflict': {
      const at = question.updatedAt ? new Date(question.updatedAt) : null
      title = m.conflictTitle
      text = at && !Number.isNaN(at.getTime()) ? t(m.conflictAt, { time: intl.formatTime(at) }) : t(m.conflictText)
      aside = choose(m.overwrite, 'overwrite', 'danger')
      buttons = [cancel, choose(m.asNew, 'new', 'primary')]
      break
    }
    case 'full':
      title = m.fullTitle
      text = t(m.fullText, { count: question.maxProjects })
      aside = computer
      buttons = [cancel, choose(m.myProjects, 'list', 'primary')]
      break
    case 'expired':
      title = m.expiredTitle
      text = t(m.expiredText)
      aside = computer
      buttons = [cancel, choose(m.signIn, 'signIn', 'primary')]
      break
    case 'tooLarge':
      title = m.tooLargeTitle
      text = t(m.tooLargeText)
      buttons = [cancel, choose(m.toComputer, 'computer', 'primary')]
      break
    case 'notAllowed':
      title = m.notAllowedTitle
      buttons = [cancel, choose(m.toComputer, 'computer', 'primary')]
      break
    case 'deleted':
      title = m.deletedTitle
      aside = computer
      buttons = [cancel, choose(m.asNew, 'new', 'primary')]
      break
    case 'otherAccount':
      title = m.otherTitle
      text = t(m.otherText)
      // Nothing of this window reaches the cloud: a file is the only way to keep the work
      buttons = [cancel, choose(m.toComputer, 'computer', 'primary')]
      break
  }

  return (
    <SaveDialog aside={aside} buttons={buttons} title={t(title)} onCancel={() => answer(null)}>
      {text ? <p className={styles.text}>{text}</p> : null}
    </SaveDialog>
  )
}

/**
 * The ThingEdu shell's questions about saving, and the line shown when a save to the cloud failed. It also takes the
 * cloud projects the home screen asks the editor to open.
 * @param props - React props.
 * @param props.className - An extra class, to place the line.
 * @returns The open question and the line, or nothing.
 */
const SaveDialogs = ({ className }: { className?: string }) => {
  const intl = useIntl()
  const vm = useVm()
  const store = useAppStore()
  const { dialog, phase } = useAppSelector((state) => state.scratchGui.saveState)
  const saver = projectSaver(vm, store)
  useCloudProjects()

  const answer: Answer = (choice, title) => saver.answer(choice === null ? null : { choice, title })

  return (
    <>
      {dialog ? <QuestionDialog key={dialog.kind} answer={answer} question={dialog} /> : null}
      {(phase === 'failed' || phase === 'offline') && !dialog ? (
        <div className={className}>
          <div className={styles.banner} role="alert">
            <span className={styles.spacer}>{intl.formatMessage(m.banner)}</span>
            <button className={styles.link} type="button" onClick={() => void saver.saveToComputer()}>
              {intl.formatMessage(m.toComputer)}
            </button>
            <button className={styles.link} type="button" onClick={() => void saver.save()}>
              {intl.formatMessage(m.retry)}
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}

export default SaveDialogs
