// Lets js/app.js load under jsc (no browser): with readyState 'loading' the page never initializes,
// but DS.App.ui (the text formatting functions) is defined.  Load this file before js/app.js.
globalThis.document = { readyState: 'loading', addEventListener() {} };
