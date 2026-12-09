/**
 * Records every record of one kind that the test itself saves (the create API response of a request whose body
 * carries the kind's unique automation marker) and removes exactly those ids after the test through the app's own
 * delete endpoint. Guarantees that create/view/edit runs leave nothing behind, even when a step fails; the Delete
 * tests still delete through the UI. deleteLinkedTime=false: test records are saved without recorded time, and
 * keeping time never removes a time entry.
 *
 * @param {object} opts
 * @param {string} opts.kind label for warnings, e.g. 'Note'
 * @param {RegExp} opts.createApi path of the create (POST) request
 * @param {string} opts.marker text every own record's request body contains
 * @param {(id: number) => string} opts.deletePath path of the delete request for an id
 * @param {Object<string, (id: number) => string>} [opts.linked] records created together with it, by response field
 *        (e.g. { caseTaskId: id => `/api/CaseTask/${id}` } for a note saved with 'Add Task'); removed first
 */
function ownRecordTracker({ kind, createApi, marker, deletePath, linked = {} }) {
    const owned = new Set();
    const linkedOwned = [];
    let auth = null, apiOrigin = null;
    return {
        attach(page) {
            page.on('request', (request) => {
                const header = request.headers().authorization;
                if (header && /\/api\//.test(request.url())) { auth = header; apiOrigin = new URL(request.url()).origin; }
            });
            page.on('response', async (response) => {
                const request = response.request();
                if (request.method() !== 'POST' || !createApi.test(new URL(response.url()).pathname)) return;
                if (!(request.postData() || '').includes(marker)) return;
                const body = await response.json().catch(() => null);
                if (!(body && body.succeeded && body.data && body.data.id)) return;
                owned.add(body.data.id);
                for (const [field, path] of Object.entries(linked)) {
                    if (body.data[field]) linkedOwned.push({ label: `${kind} ${body.data.id} ${field}`, path: path(body.data[field]) });
                }
            });
        },
        async cleanup(page) {
            const remove = async (label, path) => {
                try {
                    const response = await page.request.delete(`${apiOrigin}${path}`,
                        { headers: { authorization: auth }, params: { deleteLinkedTime: 'false' } });
                    const body = await response.json().catch(() => ({}));
                    if (!body.succeeded) console.warn(`${label} cleanup failed: HTTP ${response.status()}`);
                } catch (e) { console.warn(`${label} cleanup failed: ${e.message.split('\n')[0]}`); }
            };
            for (const { label, path } of linkedOwned.splice(0)) await remove(label, path);
            for (const id of owned) await remove(`${kind} ${id}`, deletePath(id));
            owned.clear();
        },
    };
}

module.exports = { ownRecordTracker };
