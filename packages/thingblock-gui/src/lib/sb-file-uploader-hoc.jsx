import bindAll from 'lodash.bindall';
import React from 'react';
import PropTypes from 'prop-types';
import {defineMessages, injectIntl} from 'react-intl';
import intlShape from './intlShape';
import {connect} from 'react-redux';
import log from '../lib/log';
import {
    isDesktopApp,
    pickProjectFile,
    setCurrentFile,
    setCurrentSavedProject,
    showFileInWindowTitle
} from './project-file';
import {confirmReplaceProject} from './native-dialogs';

import {
    LoadingStates,
    getIsLoadingUpload,
    getIsShowingWithoutId,
    onLoadedProject,
    requestProjectUpload
} from '../reducers/project-state';
import {setProjectTitle} from '../reducers/project-title';
import {
    openLoadingProject,
    closeLoadingProject
} from '../reducers/modals';
import {getProjectTitleFromFilename} from './sb-file-uploader-utils';

const messages = defineMessages({
    loadError: {
        id: 'gui.projectLoader.loadError',
        defaultMessage: 'The project file that was selected failed to load.',
        description: 'An error that displays when a local project file fails to load.'
    },
    exampleLoadError: {
        id: 'gui.projectLoader.exampleLoadError',
        defaultMessage: 'The example project could not be loaded.',
        description: 'An error that displays when a bundled example project fails to load.'
    }
});

/**
 * Higher Order Component to provide behavior for loading local project files into editor.
 * @param {React.Component} WrappedComponent the component to add project file loading functionality to
 * @returns {React.Component} WrappedComponent with project file loading functionality added
 *
 * <SBFileUploaderHOC>
 *     <WrappedComponent />
 * </SBFileUploaderHOC>
 */
const SBFileUploaderHOC = function (WrappedComponent) {
    class SBFileUploaderComponent extends React.Component {
        constructor (props) {
            super(props);
            bindAll(this, [
                'createFileObjects',
                'handleFinishedLoadingUpload',
                'handleStartSelectingFileUpload',
                'handleStartLoadingExample',
                'handleStartPickingDesktopFile',
                'handleChange',
                'loadProjectData',
                'onload',
                'removeFileObjects'
            ]);
        }
        componentDidUpdate (prevProps) {
            if (this.props.isLoadingUpload && !prevProps.isLoadingUpload) {
                this.handleFinishedLoadingUpload(); // cue step 5 below
            }
        }
        componentWillUnmount () {
            this.removeFileObjects();
        }
        // step 1: this is where the upload process begins
        handleStartSelectingFileUpload () {
            if (isDesktopApp()) return this.handleStartPickingDesktopFile();
            this.createFileObjects(); // go to step 2
        }
        /**
         * Desktop app: pick the project with the native Open dialog instead of an <input>, so the
         * editor knows the file's path and "Lưu" (Ctrl+S) can write back to it. Then load it through
         * the same steps as a file chosen in the browser.
         * @returns {Promise} settles once the dialog has been answered.
         */
        handleStartPickingDesktopFile () {
            this.removeFileObjects();
            return pickProjectFile().then(async file => {
                if (!file) return; // cancelled
                if (!(await this.confirmReplacingProject())) return;
                this.desktopFileToLoad = file;
                this.props.requestProjectUpload(this.props.loadingState);
            }, error => {
                log.warn(error);
                alert(this.props.intl.formatMessage(messages.loadError)); // eslint-disable-line no-alert
            });
        }
        /**
         * Open a bundled example project through the same steps as a file chosen from the computer:
         * confirm replacing the current project, move the project state to loading, then (step 5)
         * fetch the example instead of reading a local file.
         * @param {{url: string, title: string, savedId: ?string}} example - where the `.tb` is served, the
         *   project title to show once it loads, and its id when it is a project saved in the browser.
         */
        async handleStartLoadingExample (example) {
            this.removeFileObjects();
            if (!(await this.confirmReplacingProject())) return;
            this.exampleToLoad = example;
            this.props.requestProjectUpload(this.props.loadingState);
        }
        /**
         * If the user owns the project, or has changed it, ask before replacing it. (If they don't own
         * it and haven't changed it, there is nothing to lose.) Awaited: in the desktop app the
         * question is a native dialog that answers asynchronously.
         * @returns {Promise<boolean>} whether the project may be replaced.
         */
        confirmReplacingProject () {
            const {intl, isShowingWithoutId, projectChanged, userOwnsProject} = this.props;
            if (userOwnsProject || (projectChanged && isShowingWithoutId)) {
                return confirmReplaceProject(intl);
            }
            return Promise.resolve(true);
        }
        // step 2: create a FileReader and an <input> element, and issue a
        // pseudo-click to it. That will open the file chooser dialog.
        createFileObjects () {
            // redo step 7, in case it got skipped last time and its objects are
            // still in memory
            this.removeFileObjects();
            // create fileReader
            this.fileReader = new FileReader();
            this.fileReader.onload = this.onload;
            // create <input> element and add it to DOM
            this.inputElement = document.createElement('input');
            this.inputElement.accept = '.tb';
            this.inputElement.style = 'display: none;';
            this.inputElement.type = 'file';
            this.inputElement.onchange = this.handleChange; // connects to step 3
            document.body.appendChild(this.inputElement);
            // simulate a click to open file chooser dialog
            this.inputElement.click();
        }
        // step 3: user has picked a file using the file chooser dialog.
        // We don't actually load the file here, we only decide whether to do so.
        async handleChange (e) {
            const {loadingState} = this.props;
            const thisFileInput = e.target;
            if (thisFileInput.files) { // Don't attempt to load if no file was selected
                this.fileToUpload = thisFileInput.files[0];

                // If user owns the project, or user has changed the project,
                // we must confirm with the user that they really intend to
                // replace it. (If they don't own the project and haven't
                // changed it, no need to confirm.)
                const uploadAllowed = await this.confirmReplacingProject();
                if (uploadAllowed) {
                    // cues step 4
                    this.props.requestProjectUpload(loadingState);
                } else {
                    // skips ahead to step 7
                    this.removeFileObjects();
                }
            }
        }
        // step 4 is below, in mapDispatchToProps

        // step 5: called from componentDidUpdate when project state shows
        // that project data has finished "uploading" into the browser
        handleFinishedLoadingUpload () {
            if (this.desktopFileToLoad) {
                const file = this.desktopFileToLoad;
                this.desktopFileToLoad = null;
                this.loadProjectData(file.data, getProjectTitleFromFilename(file.name), messages.loadError)
                    .then(loaded => {
                        if (!loaded) return;
                        setCurrentFile(file);
                        showFileInWindowTitle(file.name);
                    });
            } else if (this.exampleToLoad) {
                const {url, title, savedId} = this.exampleToLoad;
                const errorMessage = savedId ? messages.loadError : messages.exampleLoadError;
                this.exampleToLoad = null;
                fetch(url)
                    .then(response => {
                        if (!response.ok) throw new Error(`example fetch failed: ${response.status} ${url}`);
                        return response.arrayBuffer();
                    })
                    .then(
                        data => this.loadProjectData(data, title, errorMessage)
                            .then(loaded => {
                                if (loaded && savedId) setCurrentSavedProject({id: savedId, title});
                            }),
                        error => {
                            log.warn(error);
                            // eslint-disable-next-line no-alert
                            alert(this.props.intl.formatMessage(errorMessage));
                            this.props.cancelFileUpload(this.props.loadingState);
                        }
                    );
            } else if (this.fileToUpload && this.fileReader) {
                // begin to read data from the file. When finished,
                // cues step 6 using the reader's onload callback
                this.fileReader.readAsArrayBuffer(this.fileToUpload);
            } else {
                this.props.cancelFileUpload(this.props.loadingState);
                // skip ahead to step 7
                this.removeFileObjects();
            }
        }
        // step 6: attached as a handler on our FileReader object; called when
        // file upload raw data is available in the reader
        onload () {
            if (this.fileReader) {
                const filename = this.fileToUpload && this.fileToUpload.name;
                const title = filename ? getProjectTitleFromFilename(filename) : null;
                this.loadProjectData(this.fileReader.result, title, messages.loadError);
            }
        }
        /**
         * Load project bytes into the VM, then finish the loading state whether it succeeded or not.
         * @param {ArrayBuffer} data - the `.tb` file contents.
         * @param {?string} title - the project title to set on success, if any.
         * @param {object} errorMessage - the message to alert on failure.
         * @returns {Promise<boolean>} whether the project loaded.
         */
        loadProjectData (data, title, errorMessage) {
            this.props.onLoadingStarted();
            let loadingSuccess = false;
            return this.props.vm.project.load(data)
                .then(() => {
                    if (title) this.props.onSetProjectTitle(title);
                    loadingSuccess = true;
                })
                .catch(error => {
                    log.warn(error);
                    alert(this.props.intl.formatMessage(errorMessage)); // eslint-disable-line no-alert
                })
                .then(() => {
                    this.props.onLoadingFinished(this.props.loadingState, loadingSuccess);
                    // go back to step 7: whether project loading succeeded
                    // or failed, reset file objects
                    this.removeFileObjects();
                    return loadingSuccess;
                });
        }
        // step 7: remove the <input> element from the DOM and clear reader and
        // fileToUpload reference, so those objects can be garbage collected
        removeFileObjects () {
            if (this.inputElement) {
                this.inputElement.value = null;
                document.body.removeChild(this.inputElement);
            }
            this.inputElement = null;
            this.fileReader = null;
            this.fileToUpload = null;
        }
        render () {
            const {
                 
                cancelFileUpload,
                isLoadingUpload,
                isShowingWithoutId,
                loadingState,
                onLoadingFinished,
                onLoadingStarted,
                onSetProjectTitle,
                projectChanged,
                requestProjectUpload: requestProjectUploadProp,
                 

                // Intentionally propagating this one as well, since it's used in MenuBar
                // userOwnsProject,

                ...componentProps
            } = this.props;
            return (
                <React.Fragment>
                    <WrappedComponent
                        onStartLoadingExample={this.handleStartLoadingExample}
                        onStartSelectingFileUpload={this.handleStartSelectingFileUpload}
                        {...componentProps}
                    />
                </React.Fragment>
            );
        }
    }

    SBFileUploaderComponent.propTypes = {
        canSave: PropTypes.bool,
        cancelFileUpload: PropTypes.func,
        intl: intlShape.isRequired,
        isLoadingUpload: PropTypes.bool,
        isShowingWithoutId: PropTypes.bool,
        loadingState: PropTypes.oneOf(LoadingStates),
        onLoadingFinished: PropTypes.func,
        onLoadingStarted: PropTypes.func,
        onSetProjectTitle: PropTypes.func,
        projectChanged: PropTypes.bool,
        requestProjectUpload: PropTypes.func,
        userOwnsProject: PropTypes.bool,
        vm: PropTypes.shape({
            project: PropTypes.shape({
                load: PropTypes.func
            })
        })
    };
    const mapStateToProps = (state, ownProps) => {
        const loadingState = state.scratchGui.projectState.loadingState;
        const user = state.session && state.session.session && state.session.session.user;
        return {
            isLoadingUpload: getIsLoadingUpload(loadingState),
            isShowingWithoutId: getIsShowingWithoutId(loadingState),
            loadingState: loadingState,
            projectChanged: state.scratchGui.projectChanged,
            userOwnsProject: ownProps.userOwnsProject ?? (
                ownProps.authorUsername && user &&
                    (ownProps.authorUsername === user.username)
            ),
            vm: state.scratchGui.vm
        };
    };
    const mapDispatchToProps = (dispatch, ownProps) => ({
        cancelFileUpload: loadingState => dispatch(onLoadedProject(loadingState, false, false)),
        // transition project state from loading to regular, and close
        // loading screen and file menu
        onLoadingFinished: (loadingState, success) => {
            dispatch(onLoadedProject(loadingState, ownProps.canSave, success));
            dispatch(closeLoadingProject());
        },
        // show project loading screen
        onLoadingStarted: () => dispatch(openLoadingProject()),
        onSetProjectTitle: title => dispatch(setProjectTitle(title)),
        // step 4: transition the project state so we're ready to handle the new
        // project data. When this is done, the project state transition will be
        // noticed by componentDidUpdate()
        requestProjectUpload: loadingState => dispatch(requestProjectUpload(loadingState))
    });
    // Allow incoming props to override redux-provided props. Used to mock in tests.
    const mergeProps = (stateProps, dispatchProps, ownProps) => Object.assign(
        {}, stateProps, dispatchProps, ownProps
    );
    return injectIntl(connect(
        mapStateToProps,
        mapDispatchToProps,
        mergeProps
    )(SBFileUploaderComponent));
};

export {
    SBFileUploaderHOC as default
};
