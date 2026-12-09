import { expect } from "@playwright/test";

export class DocumentPreviewComponent {
  constructor(page) {
    // Inbox preview: the innermost .preview-container holding the pdf viewer (List Unassigned nests two
    // .preview-container divs, List Extracts has one inside .view-form-container)
    this.previewContainer = page.locator('.preview-container')
      .filter({ has: page.locator('iframe[title="ng2-pdfjs-viewer"]') }).last();
    this.casePreviewContainer = page.locator('.preview-container');
    this.pdfIframe = page.locator(
      'iframe[title="ng2-pdfjs-viewer"]'
    );
  }

  async expectLoaded(caseDocs) {

    if(caseDocs){
      await expect(this.casePreviewContainer).toBeVisible();
    }else{
      await expect(this.previewContainer).toBeVisible();
    }
    await expect(this.pdfIframe).toBeVisible();
    await expect(this.pdfIframe).toHaveAttribute('src', /blob/);
  }
}