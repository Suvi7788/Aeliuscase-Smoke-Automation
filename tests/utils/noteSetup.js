const noteData = require('../../data/noteData.json');
const { NoteForm } = require('../../pages/components/NoteForm');

// Clearly identifiable, unique note text (automation prefix + scenario label + timestamp)
const uniqueNote = (label) => `${noteData.Description} [${label}] ${new Date().toISOString()}`;

/**
 * Test-owned setup: creates a uniquely labelled note through the given entry point and returns its text,
 * so View/Edit/Delete tests act only on a record they created themselves (never on existing/shared notes).
 */
// noteList (optional): verify through that list's NoteList (e.g. the dashboard tile, which must be searched)
async function createOwnNote(page, openNoteForm, label, noteList = null) {
    const noteForm = new NoteForm(page);
    const noteText = uniqueNote(label);
    await openNoteForm();
    await noteForm.fillNoteForm(noteText);
    await noteForm.saveNewNote();
    if (noteList) await noteList.expectListed(noteText);
    else await noteForm.verifyNoteListed(noteText);
    return noteText;
}

module.exports = { uniqueNote, createOwnNote };
