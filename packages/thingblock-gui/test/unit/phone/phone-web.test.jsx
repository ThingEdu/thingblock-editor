jest.mock('../../../src/lib/live-only', () => ({LIVE_ONLY: true, TOUCH_WEB: true, WEB_VIEW: true}));

import React from 'react';
import {Provider} from 'react-redux';
import configureStore from 'redux-mock-store';
import {fireEvent, render, screen} from '@testing-library/react';
import {IntlProvider} from 'react-intl';

import UnavailableStep from '../../../src/components/connection-modal/unavailable-step.jsx';
import MyProjects from '../../../src/containers/my-projects.jsx';
import {detectLocale} from '../../../src/lib/detect-locale';

jest.mock('../../../src/containers/modal.jsx', () => ({
    __esModule: true,
    default: ({children}) => <div>{children}</div>
}));

const renderWithIntl = ui => render(<IntlProvider locale="en">{ui}</IntlProvider>);

afterEach(() => window.localStorage.clear());

test('a phone that cannot connect is not told to install anything', () => {
    renderWithIntl(<UnavailableStep />);
    expect(screen.getByText(/needs ThingEdu on a computer/)).toBeTruthy();
    expect(screen.queryByText(/ThingBlock Link/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
});

test('a tablet with Web Bluetooth is only asked to check Bluetooth', () => {
    Object.defineProperty(navigator, 'bluetooth', {value: {}, configurable: true});
    renderWithIntl(<UnavailableStep />);
    expect(screen.getByText('Check that Bluetooth is enabled')).toBeTruthy();
    expect(screen.queryByText(/ThingBlock Link/)).toBeNull();
    delete navigator.bluetooth;
});

test('Vietnamese is the default although the web view reports English', () => {
    expect(detectLocale(['en', 'vi'])).toBe('vi');
});

test('a saved project opens from the list', () => {
    window.localStorage.setItem('thingblock.myProjects',
        JSON.stringify([{id: '1', title: 'Đèn nháy', savedAt: 0, data: 'Bw=='}]));
    const onSelectProject = jest.fn();
    const store = configureStore()({scratchGui: {modals: {myProjects: true}}});
    renderWithIntl(<Provider store={store}><MyProjects onSelectProject={onSelectProject} /></Provider>);
    fireEvent.click(screen.getByText('Đèn nháy'));
    expect(onSelectProject).toHaveBeenCalledWith(
        {url: 'data:application/octet-stream;base64,Bw==', title: 'Đèn nháy', savedId: '1'});
});
