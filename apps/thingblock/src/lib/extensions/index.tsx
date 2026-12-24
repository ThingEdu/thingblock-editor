import type { ComponentType, ReactElement } from 'react'
import { defineMessage, FormattedMessage, type MessageDescriptor } from 'react-intl'
import ExtensionPaneCameraAi from '../../components/extension-pane-camera-ai/extension-pane-camera-ai'
import ExtensionPaneThingbotTelemetrix from '../../components/extension-pane-thingbot-telemetrix/extension-pane-thingbot-telemetrix'
import cameraAiInsetIconURL from './camera-ai/camera-ai-small.svg'
import cameraAiIconURL from './camera-ai/camera-ai.svg'
import thingIotInsetIconURL from './thing-iot/thing-iot-small.svg'
import thingIotIconURL from './thing-iot/thing-iot.svg'
import thingbotTelemetrixInsetIconURL from './thingbot-telemetrix/thingbot-telemetrix-small.svg'
import thingbotTelemetrixIconURL from './thingbot-telemetrix/thingbot-telemetrix.svg'

/** Something an extension needs to work, shown as an icon under "Requires" on its card. */
export type Requirement = 'bluetooth' | 'webcam'

/** An entry in the extension library. */
export interface ExtensionInfo {
  name: string
  /** For a name that is translated; `name` is then its English text. */
  nameMessage?: MessageDescriptor
  extensionId: string
  iconURL: string
  insetIconURL: string
  description: ReactElement
  featured: boolean
  requires?: Requirement[]
  useAutoScan?: boolean
  /** A picture of the device, shown while it connects. */
  connectionIconURL?: string
  connectionSmallIconURL?: string
  /** A hint picture, such as the button to press, shown while the device is searched for. */
  connectionTipIconURL?: string
  /** The page the connection modal's Help buttons open. */
  helpLink?: string
  firmware?: { deviceId: string; firmwareId: string }
  connectingMessage?: ReactElement
  prescanMessage?: ReactElement
  scanBeginMessage?: ReactElement
  /** The extension's pane in the side panel, built on `ExtensionPane`; shown while the extension is in the project. */
  pane?: ComponentType
}

const extensions: ExtensionInfo[] = [
  {
    name: 'Camera AI',
    extensionId: 'cameraAi',
    iconURL: cameraAiIconURL,
    insetIconURL: cameraAiInsetIconURL,
    description: (
      <FormattedMessage
        defaultMessage="See hands and gestures through the webcam; play games on the playground."
        description="Description for the Camera AI extension"
        id="gui.extension.cameraAi.description"
      />
    ),
    featured: true,
    requires: ['webcam'],
    pane: ExtensionPaneCameraAi,
  },
  {
    name: 'ThingBot Telemetrix',
    extensionId: 'thingbotTelemetrix',
    iconURL: thingbotTelemetrixIconURL,
    insetIconURL: thingbotTelemetrixInsetIconURL,
    description: (
      <FormattedMessage
        defaultMessage="Control Arduino & ESP32 boards."
        description="Description for the ThingBot Telemetrix extension"
        id="gui.extension.thingbotTelemetrix.description"
      />
    ),
    featured: true,
    requires: ['bluetooth'],
    pane: ExtensionPaneThingbotTelemetrix,
    // Helper backend streams multiple named devices, so let the user pick from a
    // list (ScanningStep). The Web Bluetooth backend has no such list — its native
    // OS chooser is treated as an external list and forces AutoScanningStep instead;
    // see the connection-modal container's dynamic useExternalPeripheralList.
    useAutoScan: false,
    connectionSmallIconURL: thingbotTelemetrixInsetIconURL,
    // Live-mode firmware image in the ThingBot device pack, installed from the connection modal.
    firmware: { deviceId: 'thingbot', firmwareId: 'telemetrix-ble' },
    connectingMessage: (
      <FormattedMessage
        defaultMessage="Connecting"
        description="Message shown while connecting to ThingBot"
        id="gui.extension.thingbotTelemetrix.connectingMessage"
      />
    ),
    prescanMessage: (
      <FormattedMessage
        defaultMessage="Make sure your ThingBot is powered on and nearby."
        description="ThingBot pre-scan instruction"
        id="gui.extension.thingbotTelemetrix.prescanMessage"
      />
    ),
    scanBeginMessage: (
      <FormattedMessage
        defaultMessage="Select your ThingBot from the list."
        description="ThingBot scan begin instruction"
        id="gui.extension.thingbotTelemetrix.scanBeginMessage"
      />
    ),
  },
  {
    name: 'Devices',
    nameMessage: defineMessage({
      id: 'gui.extension.thingIot.name',
      defaultMessage: 'Devices',
      description: 'Name of the extension for real devices',
    }),
    extensionId: 'thingIot',
    iconURL: thingIotIconURL,
    insetIconURL: thingIotInsetIconURL,
    description: (
      <FormattedMessage
        defaultMessage="Program real lights and switches."
        description="Description for the Thing IoT extension"
        id="gui.extension.thingIot.description"
      />
    ),
    featured: true,
  },
]

export default extensions
