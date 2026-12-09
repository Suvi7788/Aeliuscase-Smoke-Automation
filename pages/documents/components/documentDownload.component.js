import { expect } from "@playwright/test";

export class DocumentDownloadComponent {
    constructor(page) {
        this.page = page;
        this.documentOptions = page.locator('button[ptooltip="Options"]').first();
        this.downloadBtn = page.locator('a:has-text("Download to PC")');
        this.downloadLetterTemplateBtn = page.locator('button:has(.pi-download)');


    }

    async downloadDocument() {
        await this.documentOptions.click();
        const [download] = await Promise.all([
            this.page.waitForEvent('download'),
            this.downloadBtn.click()
        ]);

        expect(download.suggestedFilename()).toBeTruthy();
    }

    async downloadLetterTemplate() {
        const [download] = await Promise.all([
            this.page.waitForEvent('download'),
            this.downloadLetterTemplateBtn.first().click()
        ]);

        expect(download).toBeTruthy();
    }


}