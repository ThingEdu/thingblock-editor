/**
 * The projects saved inside the browser, for a web view that cannot write files ("Bài của em").
 * They live in localStorage, so they stay on the device until the host clears the web view's data.
 */
import log from './log';

const STORAGE_KEY = 'thingblock.myProjects';

const read = () => JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');

/** @returns {Array<{id: string, title: string, savedAt: number, data: string}>} newest first. */
const listProjects = () => {
    try {
        return read().sort((a, b) => b.savedAt - a.savedAt);
    } catch (error) {
        log.warn(`listProjects: cannot read ${STORAGE_KEY}: ${error.message}`);
        return [];
    }
};

const toBase64 = blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
});

/**
 * Store a project. It replaces the saved project `id` only while that one still has this title;
 * otherwise it is added under a title no other saved project has, so a save never overwrites another one.
 * @param {Blob} content - the `.tb` bytes.
 * @param {object} options - where to store it.
 * @param {string} options.title - the project title.
 * @param {?string} [options.id] - the saved project the open one came from.
 * @returns {Promise<{id: string, title: string}>} the entry written.
 * @throws when the storage is unreadable or full.
 */
const storeProject = async (content, {title, id}) => {
    const data = await toBase64(content);
    const projects = read();
    let entry = projects.find(project => project.id === id && project.title === title);
    if (!entry) {
        const taken = new Set(projects.map(project => project.title));
        let freeTitle = title;
        for (let n = 2; taken.has(freeTitle); n++) freeTitle = `${title} (${n})`;
        entry = {id: `${Date.now()}-${projects.length}`, title: freeTitle};
        projects.push(entry);
    }
    Object.assign(entry, {data, savedAt: Date.now()});
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    return {id: entry.id, title: entry.title};
};

/**
 * @param {{data: string}} project - a saved project.
 * @returns {string} an address its bytes can be fetched from.
 */
const getProjectUrl = project => `data:application/octet-stream;base64,${project.data}`;

export {
    getProjectUrl,
    listProjects,
    storeProject
};
