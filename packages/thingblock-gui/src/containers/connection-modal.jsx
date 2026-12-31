import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';
import ConnectionModalComponent, {PHASES} from '../components/connection-modal/connection-modal.jsx';
import VM from '@thingblock/thingblock-vm';
import analytics from '../lib/analytics';
import extensionData from '../lib/libraries/extensions/index.jsx';
import {connect} from 'react-redux';

import {closeConnectionModal} from '../reducers/modals';
import {LIVE_ONLY} from '../lib/live-only';

class ConnectionModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleScanning',
            'handleCancel',
            'handleConnected',
            'handleConnecting',
            'handleDisconnect',
            'handleError',
            'handleFirmware',
            'handleHelp'
        ]);
        // A live-only editor reaches a board over Web Bluetooth alone: without it there is nothing to scan.
        this.cannotConnect = LIVE_ONLY && !navigator.bluetooth;
        let phase = this.cannotConnect ? PHASES.unavailable : PHASES.scanning;
        if (props.vm.getPeripheralIsConnected(props.extensionId)) phase = PHASES.connected;
        this.state = {
            extension: extensionData.find(ext => ext.extensionId === props.extensionId),
            phase
        };
    }
    componentDidMount () {
        this.props.vm.events.on('PERIPHERAL_CONNECTED', this.handleConnected);
        this.props.vm.events.on('PERIPHERAL_REQUEST_ERROR', this.handleError);
    }
    componentWillUnmount () {
        this.props.vm.events.removeListener('PERIPHERAL_CONNECTED', this.handleConnected);
        this.props.vm.events.removeListener('PERIPHERAL_REQUEST_ERROR', this.handleError);
    }
    handleScanning () {
        this.setState({
            phase: PHASES.scanning
        });
    }
    handleConnecting (peripheralId) {
        this.props.vm.connectPeripheral(this.props.extensionId, peripheralId);
        this.setState({
            phase: PHASES.connecting
        });
        analytics.event({
            category: 'extensions',
            action: 'connecting',
            label: this.props.extensionId
        });
    }
    handleDisconnect () {
        try {
            this.props.vm.disconnectPeripheral(this.props.extensionId);
        } finally {
            this.props.onCancel();
        }
    }
    handleCancel () {
        try {
            // If we're not connected to a peripheral, close the websocket so we stop scanning.
            if (!this.props.vm.getPeripheralIsConnected(this.props.extensionId)) {
                this.props.vm.disconnectPeripheral(this.props.extensionId);
            }
        } finally {
            // Close the modal.
            this.props.onCancel();
        }
    }
    handleError () {
        // Assume errors that come in during scanning phase are the result of not
        // having ThingBlock Link installed.
        if (this.state.phase === PHASES.scanning || this.state.phase === PHASES.unavailable) {
            this.setState({
                phase: PHASES.unavailable
            });
        } else {
            this.setState({
                phase: PHASES.error
            });
            analytics.event({
                category: 'extensions',
                action: 'connecting error',
                label: this.props.extensionId
            });
        }
    }
    handleConnected () {
        this.setState({
            phase: PHASES.connected
        });
        analytics.event({
            category: 'extensions',
            action: 'connected',
            label: this.props.extensionId
        });
    }
    handleFirmware () {
        this.setState({
            phase: PHASES.firmware
        });
    }
    handleHelp () {
        window.open(this.state.extension.helpLink, '_blank');
        analytics.event({
            category: 'extensions',
            action: 'help',
            label: this.props.extensionId
        });
    }
    render () {
        // Web Bluetooth's device selection is the browser's native OS chooser, not an
        // app-drawn list — the same "external list" case as Android CDM. Detect it with
        // the exact signal the VM's backend selection uses (navigator.bluetooth), so the
        // modal forces AutoScanningStep for Web Bluetooth and falls back to the in-app
        // ScanningStep list only for the helper backend. See scratch-vm's
        // io/transport/ble/web-bluetooth.js isSupported().
        const webBluetoothAvailable = typeof navigator !== 'undefined' && !!navigator.bluetooth;
        const useExternalPeripheralList = this.props.useExternalPeripheralList || webBluetoothAvailable;
        // Offer the firmware install only when the pack ships the image and the client can flash it
        // (the cloud client cannot, nor can a live-only editor, which has no link helper).
        const firmware = this.state.extension && this.state.extension.firmware;
        const canInstallFirmware = Boolean(!LIVE_ONLY && firmware && this.props.vm.link.backend &&
            this.props.vm.link.backend.flasher.canFlashFirmware &&
            this.props.vm.devices.getDeviceFirmware(firmware.deviceId).some(fw => fw.id === firmware.firmwareId));
        return (
            <ConnectionModalComponent
                connectedBoard={this.props.connectedBoard}
                connectingMessage={this.state.extension && this.state.extension.connectingMessage}
                connectionIconURL={this.state.extension && this.state.extension.connectionIconURL}
                connectionSmallIconURL={this.state.extension && this.state.extension.connectionSmallIconURL}
                connectionTipIconURL={this.state.extension && this.state.extension.connectionTipIconURL}
                extensionId={this.props.extensionId}
                firmware={firmware}
                name={this.state.extension && this.state.extension.name}
                phase={this.state.phase}
                prescanMessage={this.state.extension && this.state.extension.prescanMessage}
                scanBeginMessage={this.state.extension && this.state.extension.scanBeginMessage}
                title={this.props.extensionId}
                useAutoScan={this.state.extension && this.state.extension.useAutoScan}
                useExternalPeripheralList={useExternalPeripheralList}
                vm={this.props.vm}
                onCancel={this.handleCancel}
                onConnected={this.handleConnected}
                onConnecting={this.handleConnecting}
                onDisconnect={this.handleDisconnect}
                onHelp={this.cannotConnect ? null : this.handleHelp}
                onScanning={this.handleScanning}
                onUpdatePeripheral={canInstallFirmware ? this.handleFirmware : null}
            />
        );
    }
}

ConnectionModal.propTypes = {
    connectedBoard: PropTypes.shape({
        id: PropTypes.string,
        name: PropTypes.string
    }),
    extensionId: PropTypes.string.isRequired,
    onCancel: PropTypes.func.isRequired,
    useExternalPeripheralList: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapStateToProps = state => ({
    connectedBoard: state.scratchGui.board.connectedBoard,
    extensionId: state.scratchGui.connectionModal.extensionId
});

const mapDispatchToProps = dispatch => ({
    onCancel: () => {
        dispatch(closeConnectionModal());
    }
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(ConnectionModal);
