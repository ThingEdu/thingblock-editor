jest.mock('../../../src/lib/live-only', () => ({LIVE_ONLY: true, TOUCH_WEB: true, WEB_VIEW: true}));

import saveProject from '../../../src/lib/save-project';
import {forgetCurrentFile} from '../../../src/lib/project-file';
import {listProjects} from '../../../src/lib/my-projects';

const save = async (projectTitle, byte = 7) => {
    const dispatch = jest.fn();
    const saved = await saveProject({
        saveProjectSb3: () => Promise.resolve(new Blob([new Uint8Array([byte])])),
        projectTitle,
        dispatch
    });
    return {saved, actions: dispatch.mock.calls.map(([action]) => action)};
};

const savedTitles = () => listProjects()
    .map(p => p.title)
    .sort();

beforeEach(() => {
    jest.useFakeTimers();
    window.localStorage.clear();
    forgetCurrentFile();
});

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

test('saving keeps the project on the device and says so', async () => {
    const {actions} = await save('Xe dò line');
    expect(listProjects()).toEqual([expect.objectContaining({title: 'Xe dò line', data: btoa('\u0007')})]);
    expect(actions).toEqual(expect.arrayContaining([
        expect.objectContaining({alertId: 'savedInBrowser', data: {title: 'Xe dò line'}})
    ]));
});

test('saving the open project again replaces it', async () => {
    await save('A', 1);
    await save('A', 2);
    expect(listProjects()).toEqual([expect.objectContaining({title: 'A', data: btoa('\u0002')})]);
});

test('another project with the same title does not overwrite the first', async () => {
    await save('A', 1);
    forgetCurrentFile(); // another project was opened
    await save('A', 2);
    expect(savedTitles()).toEqual(['A', 'A (2)']);
});

test('a renamed project is saved beside the old one', async () => {
    await save('A');
    await save('B');
    expect(savedTitles()).toEqual(['A', 'B']);
});

test('a full storage is reported, not silent', async () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
    });
    const {saved, actions} = await save('A');
    expect(saved).toBeNull();
    expect(actions).toEqual(expect.arrayContaining([expect.objectContaining({alertId: 'saveInBrowserError'})]));
});
