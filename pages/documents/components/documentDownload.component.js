import { expect } from "@playwright/test";

export class DocumentDownloadComponent {
    constructor(page) {
        this.page = page;
        this.downloadBtn = page.locator('a:has-text("Download to PC")');
        this.downloadLetterTemplateBtn = page.locator('button:has(.pi-download)');


    }

    // openDownload: performs the click that starts the download (e.g. a document row's Options -> Download to PC).
    // Default (case Docs tab, read-only): the first document of the automation case.
    async downloadDocument(openDownload = null) {
        const start = openDownload || (async () => {
            await this.page.locator('button[ptooltip="Options"]').first().click();
            await this.downloadBtn.click();
        });
        const [download] = await Promise.all([
            this.page.waitForEvent('download'),
            start(),
        ]);
        expect(download.suggestedFilename()).toBeTruthy();
        expect(await download.failure()).toBeNull();
    }
    // Read-only: downloads the first template of the library. The file is fetched first
    // (GET /api/FileHandling/GetFirmDoc); assert it so a server error is reported as such
    async downloadLetterTemplate() {
        const downloadStarted = this.page.waitForEvent('download');
        downloadStarted.catch(() => {});   // awaited below; avoids a second 'Test ended' error when the fetch fails
        const [fetched] = await Promise.all([
            this.page.waitForResponse(r => /\/api\/FileHandling\/GetFirmDoc/i.test(r.url())),
            this.downloadLetterTemplateBtn.first().click(),
        ]);
        expect(fetched.ok(), `letter template file request returned HTTP ${fetched.status()}`).toBeTruthy();
        const download = await downloadStarted;
        expect(await download.failure()).toBeNull();
    }


}