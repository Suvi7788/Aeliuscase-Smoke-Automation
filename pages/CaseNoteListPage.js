const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const routes = require('../config/routes');
const endpoints = require('../config/endpoints');

const { NoteList } = require('./components/NoteList');

class CaseNoteListPage extends BasePage {
    constructor(page) {
        super(page)
        this.page = page;
        this.AddNoteBtn = this.page.locator('button[ptooltip="New Note"]');
        this.periodForPrintDropdown = this.page.locator("//span[@aria-label='Select Period']");
        this.thisWeekPrintOption = this.page.locator("//span[@class='ng-star-inserted'][normalize-space()='This Week']");
        this.noteOptions = this.page.locator("//button[@ptooltip='Options']").first();
        this.noteViewBtn = this.page.getByText('View Note', { exact: true }).first();
        this.noteEditBtn = this.page.getByText('Edit Note', { exact: true }).first();
        this.noteDeleteBtn = this.page.locator("//button[@ptooltip='Delete Note']").first();
        this.deleteNoteConfirmButton = this.page.getByRole('button', { name: 'Proceed' });
        this.noteList = new NoteList(page, page.getByRole('textbox', { name: 'Search Notes' }));

    }

    async openNoteForm() {
        await this.AddNoteBtn.click();
    }

    async verifyRecordCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully created' })).toBeVisible();
    }

    async verifyNoteInCaseNoteList(caseId) {
        await this.gotoAndWaitForAPI(routes.caseNoteList(caseId), endpoints.GetCaseNote);
    }

    async selectPeriodForPrint(){
        await this.periodForPrintDropdown.click();
    }

    async selectThisWeekForPrint(){
        await this.thisWeekPrintOption.click();
    }

    // Act on the note identified by its unique text (previously the first note in the list)
    async viewNote(noteText){
        await this.noteList.view(noteText);
    }


    async navigateToEditNote(noteText){
        await this.noteList.edit(noteText);
    }

    async verifyEditNote(){
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully updated' })).toBeVisible();
    }

    async deleteNote(noteText){
        await this.noteList.delete(noteText);
    }

    async verifyDeleteNote(noteText){
        await this.noteList.expectNotListed(noteText);
    }
}
module.exports = { CaseNoteListPage };