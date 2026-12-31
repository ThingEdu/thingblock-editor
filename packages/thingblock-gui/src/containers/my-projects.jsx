import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {defineMessages, FormattedMessage, useIntl} from 'react-intl';
import {connect} from 'react-redux';

import Modal from './modal.jsx';
import {getProjectUrl, listProjects} from '../lib/my-projects';
import {closeMyProjects} from '../reducers/modals';

import styles from '../components/my-projects/my-projects.css';

const messages = defineMessages({
    title: {
        id: 'gui.myProjects.title',
        defaultMessage: 'My projects',
        description: 'Heading of the list of projects saved on this device'
    }
});

/** The list of projects saved on this device. Choosing one opens it like a bundled example. */
const MyProjects = ({visible, onRequestClose, onSelectProject}) => {
    const intl = useIntl();
    const handleSelect = useCallback(event => {
        const project = listProjects().find(p => p.id === event.currentTarget.value);
        onRequestClose();
        if (project) {
            const {id, title} = project;
            onSelectProject({url: getProjectUrl(project), title, savedId: id});
        }
    }, [onRequestClose, onSelectProject]);

    if (!visible) return null;
    const projects = listProjects();
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(messages.title)}
            id="myProjects"
            onRequestClose={onRequestClose}
        >
            <div className={styles.body}>
                <p className={styles.note}>
                    <FormattedMessage
                        defaultMessage={'These projects are on this device. ' +
                            'Signing out or removing the app deletes them.'}
                        description="Explains where the projects saved on this device are kept"
                        id="gui.myProjects.note"
                    />
                </p>
                {projects.length === 0 && (
                    <p>
                        <FormattedMessage
                            defaultMessage="Nothing saved yet. Choose File > Save to keep the open project."
                            description="Shown when no project is saved on this device"
                            id="gui.myProjects.empty"
                        />
                    </p>
                )}
                {projects.map(project => (
                    <button
                        className={styles.project}
                        key={project.id}
                        type="button"
                        value={project.id}
                        onClick={handleSelect}
                    >
                        <span>{project.title}</span>
                        <span className={styles.date}>{intl.formatDate(project.savedAt)}</span>
                    </button>
                ))}
            </div>
        </Modal>
    );
};

MyProjects.propTypes = {
    onRequestClose: PropTypes.func.isRequired,
    onSelectProject: PropTypes.func.isRequired,
    visible: PropTypes.bool
};

export default connect(
    state => ({visible: state.scratchGui.modals.myProjects}),
    dispatch => ({onRequestClose: () => dispatch(closeMyProjects())})
)(MyProjects);
