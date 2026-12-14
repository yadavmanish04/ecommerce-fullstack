// User ke search text ke special characters (. * + ?) ko literal bana deta hai
module.exports = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');