import{DEFAULT_HOTKEYS}from'@rpen/core/preferences.mjs';
export function effectiveHostShortcuts(preferences){const stored=preferences?.hotkeys??{};return Object.fromEntries(Object.entries(DEFAULT_HOTKEYS).map(([key,fallback])=>[key,Object.hasOwn(stored,key)?stored[key]:fallback]));}
export function hasEventSelection(session){return !!session&&((session.eventSelection?.size??0)>0||[...(session.multiEventSelection?.values?.()??[])].some(selection=>selection.size>0)||session.largeDocument?.logicalSelection?.kind==='events');}
