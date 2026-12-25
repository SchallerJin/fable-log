/**
* Turn what a log call is given into text
*
* Nothing in here throws.  A log call often runs where nobody catches an exception, such as a database callback, and there
* an exception ends the whole process.
*
* @author Steven Velozo <steven@velozo.com>
*/

// Each level of an object is indented further than the one around it, so the text of a deep object is mostly spaces: a
// megabyte of data that sits 500 levels down takes 500 megabytes.  Indented text longer than this goes on one line instead.
const MAXIMUM_INDENTED_LENGTH = 10000000;

// An object or a message that is longer than this is not printed.  The longest string Node can make is a few times longer,
// so there is always room for what a logger puts around it.
const MAXIMUM_LENGTH = 100000000;

const MAXIMUM_REASON_LENGTH = 300;

// Thrown to stop JSON.stringify before the text fills the memory, and caught again in here
const TOO_LONG = new RangeError(`longer than ${MAXIMUM_LENGTH} characters`);

// Say in one line why something is not printed.  Code can throw anything, even something that throws when it is looked at.
const describeError = (pError) =>
{
	try
	{
		let tmpReason = (pError && pError.message) ? pError.message : pError;
		return `${tmpReason}`.slice(0, MAXIMUM_REASON_LENGTH).replace(/\s+/g, ' ');
	}
	catch (pDescriptionError)
	{
		return 'unknown reason';
	}
};

// Give a text back, or throw when it is longer than a number of characters.  Some objects have no text at all, which is fine.
const checkLength = (pText, pMaximumLength) =>
{
	if ((typeof(pText) === 'string') && (pText.length > pMaximumLength))
	{
		throw TOO_LONG;
	}
	return pText;
};

// The same text as JSON.stringify(pObject, null, pIndent), or an exception when that is longer than a number of characters
const stringifyWithin = (pObject, pIndent, pMaximumLength) =>
{
	// JSON.stringify calls the function below for every value, with the object the value is in as "this".  It returns every
	// value as it is, so the text stays the same.  It only counts, roughly, how long the text is by now.
	let tmpLength = 0;
	let tmpOpenObjects = [];

	return checkLength(JSON.stringify(pObject,
		function (pKey, pValue)
		{
			while (tmpOpenObjects.length > 0 && tmpOpenObjects[tmpOpenObjects.length - 1] !== this)
			{
				tmpOpenObjects.pop();
			}

			tmpLength += (pIndent * tmpOpenObjects.length) + (Array.isArray(this) ? 0 : pKey.length) + ((typeof(pValue) === 'string') ? pValue.length : 1) + 1;
			if (tmpLength > pMaximumLength)
			{
				throw TOO_LONG;
			}

			if ((typeof(pValue) === 'object') && (pValue !== null))
			{
				tmpOpenObjects.push(pValue);
			}
			return pValue;
		}, pIndent), pMaximumLength);
};

const stringifyOnOneLine = (pObject) =>
{
	try
	{
		return stringifyWithin(pObject, 0, MAXIMUM_LENGTH);
	}
	catch (pError)
	{
		if (pError === TOO_LONG)
		{
			throw pError;
		}
		// JSON.stringify gets further into nested lists when it has no function to call, so it has the last word
		return checkLength(JSON.stringify(pObject), MAXIMUM_LENGTH);
	}
};

/**
* Get the JSON of an object, or a note that says why there is none.
*
* @param {any} pObject - The object to print
* @param {number} [pIndent] - The number of spaces to indent each level with.  Without it, the JSON is on one line.
* @return {string|undefined} The text, or undefined for what JSON has no text for (such as a function)
*/
const stringifyObject = (pObject, pIndent) =>
{
	try
	{
		if (pIndent > 0)
		{
			try
			{
				return stringifyWithin(pObject, pIndent, MAXIMUM_INDENTED_LENGTH);
			}
			catch (pError)
			{
				// Most of the time it is too long because of the indentation, so go on without that.  Any other error comes back there.
			}
		}
		return stringifyOnOneLine(pObject);
	}
	catch (pError)
	{
		return `[Object not printed: ${describeError(pError)}]`;
	}
};

/**
* Get the text of a log message, or a note that says why there is none.
*
* @param {any} pMessage - The message, which is a string most of the time
* @return {string} The text
*/
const stringifyMessage = (pMessage) =>
{
	try
	{
		return checkLength(String(pMessage), MAXIMUM_LENGTH);
	}
	catch (pError)
	{
		return `[Message not printed: ${describeError(pError)}]`;
	}
};

module.exports = (
	{
		stringifyObject: stringifyObject,
		stringifyMessage: stringifyMessage
	});
