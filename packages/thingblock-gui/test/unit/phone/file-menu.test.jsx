jest.mock('../../../src/lib/live-only', () => ({LIVE_ONLY: true, TOUCH_WEB: true, WEB_VIEW: true}));
jest.mock('../../../src/containers/sb3-downloader.jsx', () => ({
    __esModule: true,
    default: ({children}) => children('', () => {}, () => {}) // eslint-disable-line react/prop-types
}));

import React from 'react';
import {Provider} from 'react-redux';
import configureStore from 'redux-mock-store';
import {fireEvent, render, screen} from '@testing-library/react';
import {IntlProvider} from 'react-intl';

import FileMenu from '../../../src/components/menu-bar/file-menu.jsx';
import {MenuRefProvider} from '../../../src/contexts/menu-ref-context.jsx';

test('the web view offers Save and My projects, and no "Save as"', () => {
    const store = configureStore()({locales: {isRtl: false}});
    render(
        <Provider store={store}>
            <IntlProvider locale="en">
                <MenuRefProvider>
                    <FileMenu
                        canCreateCopy={false}
                        canRemix={false}
                        canSave={false}
                        depth={1}
                        getSaveToComputerHandler={jest.fn()}
                        onClickNew={jest.fn()}
                        onStartSelectingFileUpload={jest.fn()}
                    />
                </MenuRefProvider>
            </IntlProvider>
        </Provider>
    );
    fireEvent.click(screen.getByText('File'));
    expect(screen.queryByText('Save')).not.toBeNull();
    expect(screen.queryByText('My projects...')).not.toBeNull();
    expect(screen.queryByText('Save as…')).toBeNull();
});
