import { expect, test } from 'vitest'
import vi from '../../src/locales/vi.json'

// The strings QA found still in English with the editor in Tiếng Việt (#48).
const REQUIRED: (keyof typeof vi)[] = [
  'gui.menuBar.settings',
  'gui.menuBar.selectBoard',
  'gui.menuBar.debug',
  'gui.serialLog.clearMonitor',
  'gui.sharedMessages.loadFromComputerTitle',
  'gui.sharedMessages.replaceProjectWarning',
  'gui.gui.addPeripheral',
  // Board menu, code tab, connecting and the board picker's descriptions (#48).
  'gui.menuBar.board',
  'gui.gui.codeTab',
  'gui.connection.firmware.connecting',
  'gui.boardListDialog.connecting',
  'gui.boardListDialog.connectError',
  'device.thingbot.description',
  'device.cobot.description',
  'device.viaBanhMi.description',
  // Live mode and Arduino pin blocks, which the VM resolves from the editor's messages.
  'thingbotTelemetrix.controlDC',
  'arduino.digitalRead',
  // The desktop app's top bar, its menus and the empty serial monitor.
  'gui.menuBar.file',
  'gui.menuBar.open',
  'gui.menuBar.backToHome',
  'gui.menuBar.appearance',
  'gui.settingsModal.blockTheme',
  'gui.serialLog.empty',
  'gui.connection.auto-scanning.updatePeripheralPrompt',
  'gui.aria.clearButton',
  'gui.settingsModal.cloudClientDescription',
  'gui.sharedMessages.sprite',
]

test.each(REQUIRED)('%s has a Vietnamese translation', (id) => {
  expect(typeof vi[id]).toBe('string')
  expect(vi[id].length).toBeGreaterThan(0)
})

test('block arguments keep their [NAME] slots in translation', () => {
  expect(vi['thingbotTelemetrix.controlDC']).toContain('[MOTOR_ID]')
  expect(vi['thingbotTelemetrix.controlDC']).toContain('[SPEED]')
  expect(vi['arduino.digitalWrite']).toContain('[PIN]')
  expect(vi['arduino.digitalWrite']).toContain('[LEVEL]')
})

// The device blocks, which teach with real lights and switches.
test('the device category and its labels read as agreed', () => {
  expect(vi['thingIot.name']).toBe('Thiết bị')
  expect(vi['thingIot.menu.unknown']).toBe('Thiết bị lạ')
  expect(vi['thingIot.turn']).toContain('[DEVICE]')
  expect(vi['thingIot.turn']).toContain('[STATE]')
  expect(vi['thingIot.setBrightness']).toContain('[LIGHT]')
  expect(vi['thingIot.setBrightness']).toContain('[VALUE]')
})
