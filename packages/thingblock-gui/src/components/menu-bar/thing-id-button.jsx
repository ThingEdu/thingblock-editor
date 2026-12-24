import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import {defineMessages, injectIntl} from 'react-intl';
import intlShape from '../../lib/intlShape.js';
import VM from '@thingblock/thingblock-vm';

import {
    clearSignIn,
    fetchMe,
    openSignIn,
    readSignIn,
    resolveServer,
    saveSignIn
} from '../../lib/thing-id';
import styles from './connect-thingbot-button.css';

// Mirrors ThingIdEvent in thingblock-vm (src/event/event-name.ts).
const SESSION_EXPIRED = 'THING_ID_SESSION_EXPIRED';

const messages = defineMessages({
    signIn: {
        defaultMessage: 'Sign in to Thing ID',
        description: 'Menu bar button that signs in to the Thing ID account (id.thing.ai.vn)',
        id: 'gui.menuBar.thingId.signIn'
    },
    signingIn: {
        defaultMessage: 'Thing ID · signing in…',
        description: 'Menu bar button while the Thing ID sign-in window is open',
        id: 'gui.menuBar.thingId.signingIn'
    },
    signedIn: {
        defaultMessage: 'Thing ID · {name}',
        description: 'Menu bar button when signed in to Thing ID; {name} is the account name',
        id: 'gui.menuBar.thingId.signedIn'
    },
    signOutTitle: {
        defaultMessage: 'Signed in as {name}. Click to sign out.',
        description: 'Tooltip of the Thing ID menu bar button when signed in',
        id: 'gui.menuBar.thingId.signOutTitle'
    },
    offline: {
        defaultMessage: 'Thing ID · offline',
        description: 'Menu bar button when the Thing ID server cannot be reached',
        id: 'gui.menuBar.thingId.offline'
    }
});

/**
 * The editor's one Thing ID sign-in: the account that will save projects and that extensions such as
 * Thing IoT use to reach the class's devices. It hands the session to the VM (`vm.setThingIdSession`).
 */
class ThingIdButton extends React.Component {
    constructor (props) {
        super(props);
        this.server = resolveServer(props.search, props.store);
        this.state = {status: 'signedOut', name: null};
        this.handleClick = this.handleClick.bind(this);
        this.handleExpired = this.handleExpired.bind(this);
    }

    componentDidMount () {
        this.mounted = true;
        this.props.vm.events?.on(SESSION_EXPIRED, this.handleExpired);
        const remembered = readSignIn(this.props.store);
        if (remembered) this.useToken(remembered.token, remembered.name);
    }

    componentWillUnmount () {
        this.mounted = false;
        this.props.vm.events?.removeListener(SESSION_EXPIRED, this.handleExpired);
    }

    async handleClick () {
        if (this.state.status === 'signingIn') return;
        if (this.state.status === 'signedIn' || this.state.status === 'offline') {
            this.signOut();
            return;
        }
        this.setState({status: 'signingIn'});
        const token = await this.props.openSignIn(this.server, this.props.win);
        if (!this.mounted) return;
        if (token) await this.useToken(token, null);
        else this.setState({status: 'signedOut'});
    }

    // The server refused the token (expired, revoked): back to signed out.
    handleExpired () {
        this.signOut();
    }

    async useToken (token, rememberedName) {
        const result = await fetchMe(this.server, token, this.props.fetch);
        if (!this.mounted) return;
        if (result.status === 'expired') {
            this.signOut();
            return;
        }
        const name = result.user?.name ?? rememberedName ?? '';
        saveSignIn(this.props.store, token, name);
        this.setState({status: result.status === 'ok' ? 'signedIn' : 'offline', name});
        this.props.vm.setThingIdSession({
            server: this.server,
            token,
            name,
            role: result.user?.role
        });
    }

    signOut () {
        clearSignIn(this.props.store);
        this.setState({status: 'signedOut', name: null});
        this.props.vm.setThingIdSession(null);
    }

    render () {
        const {intl, className} = this.props;
        const {status, name} = this.state;
        const label = {
            signedOut: intl.formatMessage(messages.signIn),
            signingIn: intl.formatMessage(messages.signingIn),
            signedIn: intl.formatMessage(messages.signedIn, {name}),
            offline: intl.formatMessage(messages.offline)
        }[status];
        return (
            <button
                className={classNames(className, {
                    [styles.connecting]: status === 'signingIn',
                    [styles.connected]: status === 'signedIn'
                })}
                data-testid="thing-id-button"
                title={status === 'signedIn' ? intl.formatMessage(messages.signOutTitle, {name}) : null}
                onClick={this.handleClick}
            >
                {status !== 'signedOut' && <span className={styles.indicator} />}
                {label}
            </button>
        );
    }
}

ThingIdButton.propTypes = {
    className: PropTypes.string,
    fetch: PropTypes.func,
    intl: intlShape,
    openSignIn: PropTypes.func,
    search: PropTypes.string,
    store: PropTypes.shape({getItem: PropTypes.func, setItem: PropTypes.func, removeItem: PropTypes.func}),
    vm: PropTypes.instanceOf(VM).isRequired,
    win: PropTypes.object // eslint-disable-line react/forbid-prop-types
};

ThingIdButton.defaultProps = {
    fetch: (...args) => globalThis.fetch(...args),
    openSignIn: openSignIn,
    search: typeof window === 'undefined' ? '' : window.location.search,
    store: typeof window === 'undefined' ? null : window.localStorage,
    win: typeof window === 'undefined' ? null : window
};

export {ThingIdButton};
export default injectIntl(ThingIdButton);
