/**
* Unit tests for log calls that are given something they cannot print
*
* A log call often runs where nobody catches an exception, such as a database callback.  An exception ends the process there,
* so no log call may throw because of what it is asked to print.
*
* @license     MIT
*
* @author      Steven Velozo <steven@velozo.com>
*/

const Chai = require("chai");
const Expect = Chai.expect;

const libFS = require('fs');

const libFableLog = require('../source/Fable-Log.js');

const TEST_LOG_FILE = './Fable-Log-Unprintable-Test.log';

// Data that sits a number of levels down, like a record somebody sends to a server
const buildNestedObject = (pLevels, pData) =>
{
	let tmpObject = pData;
	for (let i = 0; i < pLevels; i++)
	{
		tmpObject = { a: tmpObject };
	}
	return tmpObject;
};

// About a megabyte of data
const buildMegabyte = () => { return new Array(500000).fill(1); };

const buildCircularObject = () =>
{
	let tmpObject = { Name: 'Circle' };
	tmpObject.Self = tmpObject;
	return tmpObject;
};

const buildThrowingObject = (pThrown) =>
{
	return { toJSON: () => { throw pThrown; } };
};

// What JSON.stringify throws on, and what the note has to say about it
const UNPRINTABLE_OBJECTS = (
	[
		{ Name: 'a circular object', Build: buildCircularObject, Reason: /circular structure to JSON.*Self/ },
		{ Name: 'a BigInt', Build: () => { return BigInt(12); }, Reason: /BigInt/ },
		{ Name: 'an object with a BigInt in it', Build: () => { return { Count: BigInt(12) }; }, Reason: /BigInt/ },
		{ Name: 'an object whose toJSON throws', Build: () => { return buildThrowingObject(new Error('No JSON today')); }, Reason: /No JSON today/ },
		{ Name: 'an object with a getter that throws', Build: () => { return { get Title() { throw new Error('No title'); } }; }, Reason: /No title/ },
		{ Name: 'an object too large to print', Build: () => { return new Array(60).fill('x'.repeat(10000000)); }, Reason: /longer than 100000000 characters/ },
		{ Name: 'a list both too deep and too large to print', Build: () => { let tmpList = 'x'.repeat(100000000); for (let i = 0; i < 4000; i++) { tmpList = [tmpList]; } return tmpList; }, Reason: /longer than 100000000 characters/ },
		{ Name: 'an object nested too deep to print', Build: () => { return buildNestedObject(100000, 1); }, Reason: /call stack/ },
		{ Name: 'a toJSON that throws undefined', Build: () => { return buildThrowingObject(undefined); }, Reason: /undefined/ },
		{ Name: 'a toJSON that throws null', Build: () => { return buildThrowingObject(null); }, Reason: /null/ },
		{ Name: 'a toJSON that throws an error with a very long message', Build: () => { return buildThrowingObject(new Error('x'.repeat(1000000))); }, Reason: /x{300}/ },
		{ Name: 'a toJSON that throws something unprintable', Build: () => { return buildThrowingObject(Object.create(null)); }, Reason: /unknown reason/ },
		{ Name: 'a toJSON that throws an error with a message that throws', Build: () => { return buildThrowingObject({ get message() { throw new Error('No message'); } }); }, Reason: /unknown reason/ },
		{ Name: 'a toJSON that throws a proxy that throws', Build: () => { return buildThrowingObject(new Proxy({}, { get: () => { throw new Error('No get'); }, getPrototypeOf: () => { throw new Error('No prototype'); } })); }, Reason: /unknown reason/ }
	]);

// Messages that a template string throws on
const UNPRINTABLE_MESSAGES = (
	[
		{ Name: 'an object without a prototype', Build: () => { return Object.create(null); }, Text: /^\[Message not printed: .*primitive value.*\]$/ },
		{ Name: 'a record with a toString of its own', Build: () => { return JSON.parse('{"toString":1,"valueOf":1}'); }, Text: /^\[Message not printed: .*primitive value.*\]$/ },
		{ Name: 'an object whose toString throws', Build: () => { return { toString: () => { throw new Error('No text today'); } }; }, Text: /^\[Message not printed: No text today\]$/ },
		{ Name: 'a text too long to print', Build: () => { return 'x'.repeat(100000001); }, Text: /^\[Message not printed: longer than 100000000 characters\]$/ },
		{ Name: 'a symbol', Build: () => { return Symbol('Luggage'); }, Text: /^Symbol\(Luggage\)$/ }
	]);

// These have to look the way JSON.stringify has always printed them
const ORDINARY_OBJECTS = (
	[
		{ Name: 'a record', Build: () => { return { IDBook: 12, Title: 'Dune "I"\n', Price: 9.99, Sold: true, Removed: null, Missing: undefined, Tags: ['a', 'b'], Author: { Name: 'Frank' } }; } },
		{ Name: 'a list of records', Build: () => { return [{ IDBook: 1 }, { IDBook: 2, Pages: [] }, {}, [], [[1], [2, [3]]]]; } },
		{ Name: 'the same object twice', Build: () => { let tmpAuthor = { Name: 'Frank', Books: [1, 2] }; return { First: tmpAuthor, Second: { Again: tmpAuthor }, Third: [tmpAuthor, tmpAuthor] }; } },
		{ Name: 'values JSON has no word for', Build: () => { return { Function: () => {}, Symbol: Symbol('s'), Numbers: [NaN, Infinity, -0], Hole: [, 1, undefined, () => {}] }; } },
		{ Name: 'objects with a toJSON', Build: () => { return { Date: new Date(0), Own: { toJSON: (pKey) => { return { Key: pKey }; } }, Buffer: Buffer.from('abc') }; } },
		{ Name: 'boxed values, maps and typed arrays', Build: () => { return [new String('s'), new Number(1), new Boolean(false), new Map([[1, 2]]), new Set([1]), new Uint8Array(3)]; } },
		{ Name: 'a string', Build: () => { return 'Just text'; } },
		{ Name: 'a number', Build: () => { return 0; } },
		{ Name: 'false', Build: () => { return false; } },
		{ Name: 'null', Build: () => { return null; } },
		{ Name: 'a function', Build: () => { return () => {}; } },
		{ Name: 'an empty object', Build: () => { return {}; } },
		{ Name: 'an error', Build: () => { return new Error('Nothing of it is enumerable'); } },
		{ Name: 'an object nested 500 levels', Build: () => { return buildNestedObject(500, 'Deep down'); } },
		{ Name: 'a list of 20000 records', Build: () => { return new Array(20000).fill({ IDBook: 12, Title: 'Dune', Author: { Name: 'Frank' } }); } }
	]);

// Run log calls on a console logger, and return everything they print as a list with one entry for each console.log
const logToConsole = (fLogCalls) =>
{
	let tmpFableLog = new libFableLog({ Product: 'Unprintable', LogStreams: [{ loggertype: 'console', level: 'trace', showtimestamps: false }] });
	tmpFableLog.initialize();

	let tmpPrinted = [];
	let tmpConsoleLog = console.log;
	console.log = (pText) => { tmpPrinted.push(pText); };
	try
	{
		fLogCalls(tmpFableLog);
	}
	finally
	{
		console.log = tmpConsoleLog;
	}
	return tmpPrinted;
};

// Run log calls on a flat file logger, and call back with what is in the file when it is done
const logToFile = (fLogCalls, fComplete) =>
{
	let tmpFableLog = new libFableLog({ Product: 'Unprintable', LogStreams: [{ loggertype: 'simpleflatfile', level: 'trace', showtimestamps: false, outputloglinestoconsole: false, outputobjectstoconsole: false, path: TEST_LOG_FILE }] });
	tmpFableLog.initialize();

	let tmpLogger = tmpFableLog.logStreams[0];
	fLogCalls(tmpFableLog);

	let fCloseWhenWritten = () =>
	{
		if (tmpLogger.activelyWriting)
		{
			return setTimeout(fCloseWhenWritten, 5);
		}
		tmpLogger.closeWriter(() => { return fComplete(libFS.readFileSync(TEST_LOG_FILE, 'utf8')); });
	};
	fCloseWhenWritten();
};

const removeTestLogFile = () =>
{
	if (libFS.existsSync(TEST_LOG_FILE))
	{
		libFS.unlinkSync(TEST_LOG_FILE);
	}
};

suite
(
	'Fable-Log-Unprintable',
	function()
	{
		this.timeout(20000);

		setup(removeTestLogFile);
		teardown(removeTestLogFile);

		suite
		(
			'Console Logger',
			function()
			{
				UNPRINTABLE_OBJECTS.forEach((pCase) =>
				{
					test
					(
						`${pCase.Name} leaves the message and a note`,
						function()
						{
							let tmpPrinted = logToConsole((pLog) => { pLog.error('Before the object', pCase.Build()); });

							Expect(tmpPrinted.length).to.equal(2);
							Expect(tmpPrinted[0]).to.equal('[error] (Unprintable): Before the object');
							Expect(tmpPrinted[1]).to.match(/^\[Object not printed: .*\]$/);
							Expect(tmpPrinted[1]).to.match(pCase.Reason);
							Expect(tmpPrinted[1].length).to.be.lessThan(400);
						}
					);
				});
				UNPRINTABLE_MESSAGES.forEach((pCase) =>
				{
					test
					(
						`${pCase.Name} as the message`,
						function()
						{
							let tmpPrinted = logToConsole((pLog) => { pLog.info(pCase.Build(), { Value: 1 }); });

							Expect(tmpPrinted.length).to.equal(2);
							Expect(tmpPrinted[0].indexOf('[info] (Unprintable): ')).to.equal(0);
							Expect(tmpPrinted[0].slice('[info] (Unprintable): '.length)).to.match(pCase.Text);
							Expect(tmpPrinted[1]).to.equal('{\n  "Value": 1\n}');
						}
					);
				});
				ORDINARY_OBJECTS.forEach((pCase) =>
				{
					test
					(
						`${pCase.Name} is printed as before`,
						function()
						{
							let tmpObject = pCase.Build();
							Expect(logToConsole((pLog) => { pLog.info('Ordinary', tmpObject); })).to.deep.equal(['[info] (Unprintable): Ordinary', JSON.stringify(tmpObject, null, 2)]);
						}
					);
				});
				test
				(
					'an object is asked for its JSON only once',
					function()
					{
						let tmpCalls = 0;
						logToConsole((pLog) => { pLog.info('Once', { toJSON: () => { tmpCalls++; return { Value: tmpCalls }; } }); });
						Expect(tmpCalls).to.equal(1);
					}
				);
				test
				(
					'a megabyte that is nested 500 levels is printed whole, on one line',
					function()
					{
						// Indented, this is 500 MB of spaces around 1 MB of data
						let tmpObject = buildNestedObject(500, buildMegabyte());
						let tmpPrinted = logToConsole((pLog) => { pLog.info('Deep', tmpObject); });
						Expect(tmpPrinted.length).to.equal(2);
						// Not a chai comparison, which would print both megabytes when it fails
						Expect(tmpPrinted[1] === JSON.stringify(tmpObject)).to.equal(true);
					}
				);
				test
				(
					'lists nested as deep as JSON.stringify can go are printed whole',
					function()
					{
						// JSON.stringify itself gets to about 6800 levels.  With a function to call for every value it gets to 2600.
						let tmpList = ['Deep down'];
						for (let i = 0; i < 4000; i++)
						{
							tmpList = [tmpList];
						}
						let tmpPrinted = logToConsole((pLog) => { pLog.info('Lists', tmpList); });
						Expect(tmpPrinted[1] === JSON.stringify(tmpList)).to.equal(true);
					}
				);
				test
				(
					'the indentation goes at ten million characters',
					function()
					{
						// Indented, there are 13 characters around the text
						let tmpLongest = { a: 'x'.repeat(10000000 - 13) };
						let tmpTooLong = { a: 'x'.repeat(10000000 - 12) };
						let tmpPrinted = logToConsole((pLog) => { pLog.info('Longest', tmpLongest); pLog.info('Too long', tmpTooLong); });
						Expect(tmpPrinted[1].length).to.equal(10000000);
						Expect(tmpPrinted[1] === JSON.stringify(tmpLongest, null, 2)).to.equal(true);
						Expect(tmpPrinted[3] === JSON.stringify(tmpTooLong)).to.equal(true);
					}
				);
				test
				(
					'time messages do not throw either',
					function()
					{
						let tmpPrinted = logToConsole((pLog) =>
							{
								pLog.logTime(Object.create(null), buildCircularObject());
								pLog.logTimeDelta(10, Object.create(null), buildCircularObject());
								pLog.logTimeDeltaHuman(10, Object.create(null), buildCircularObject());
								pLog.logTimeDeltaRelative(pLog.getTimeStamp(), Object.create(null), buildCircularObject());
								pLog.logTimeDeltaRelativeHuman(pLog.getTimeStamp(), Object.create(null), buildCircularObject());
							});
						Expect(tmpPrinted.length).to.equal(10);
						for (let i = 0; i < tmpPrinted.length; i += 2)
						{
							Expect(tmpPrinted[i]).to.match(/^\[info\] \(Unprintable\): \[Message not printed: .*\] .*epoch/);
							Expect(tmpPrinted[i + 1]).to.match(/^\[Object not printed: .*\]$/);
						}
					}
				);
			}
		);

		suite
		(
			'Simple Flat File Logger',
			function()
			{
				UNPRINTABLE_OBJECTS.forEach((pCase) =>
				{
					test
					(
						`${pCase.Name} leaves the message and a note, and the lines after it are right`,
						function(fDone)
						{
							logToFile(
								(pLog) =>
								{
									pLog.error('Before the object', pCase.Build());
									pLog.info('Without an object');
									pLog.info('With an object', { Value: 1 });
								},
								(pFileContents) =>
								{
									let tmpLines = pFileContents.split('\n');
									Expect(tmpLines[0]).to.equal('[error] (Unprintable): Before the object');
									Expect(tmpLines[1]).to.match(/^\[Object not printed: .*\]$/);
									Expect(tmpLines[1]).to.match(pCase.Reason);
									Expect(tmpLines.slice(2)).to.deep.equal(['[info] (Unprintable): Without an object', '[info] (Unprintable): With an object', '{', '    "Value": 1', '}', '', '']);
									return fDone();
								});
						}
					);
				});
				UNPRINTABLE_MESSAGES.forEach((pCase) =>
				{
					test
					(
						`${pCase.Name} as the message`,
						function(fDone)
						{
							logToFile(
								(pLog) => { pLog.info(pCase.Build(), { Value: 1 }); },
								(pFileContents) =>
								{
									let tmpLines = pFileContents.split('\n');
									Expect(tmpLines[0].slice('[info] (Unprintable): '.length)).to.match(pCase.Text);
									Expect(tmpLines.slice(1)).to.deep.equal(['{', '    "Value": 1', '}', '', '']);
									return fDone();
								});
						}
					);
				});
				test
				(
					'ordinary objects are written as before',
					function(fDone)
					{
						let tmpExpected = '';
						logToFile(
							(pLog) =>
							{
								ORDINARY_OBJECTS.forEach((pCase) =>
								{
									let tmpObject = pCase.Build();
									tmpExpected += `[info] (Unprintable): ${pCase.Name}\n${JSON.stringify(tmpObject, null, 4)}\n`;
									pLog.info(pCase.Name, tmpObject);
								});
							},
							(pFileContents) =>
							{
								Expect(pFileContents === `${tmpExpected}\n`).to.equal(true);
								return fDone();
							});
					}
				);
				test
				(
					'a megabyte that is nested 500 levels is written whole, on one line',
					function(fDone)
					{
						let tmpObject = buildNestedObject(500, buildMegabyte());
						logToFile(
							(pLog) => { pLog.info('Deep', tmpObject); },
							(pFileContents) =>
							{
								Expect(pFileContents === `[info] (Unprintable): Deep\n${JSON.stringify(tmpObject)}\n\n`).to.equal(true);
								return fDone();
							});
					}
				);
				test
				(
					'lines that wait for a busy file are not put into one string',
					function()
					{
						// Node throws when a string gets longer than about 500 million characters.  The lines that wait for the file can be more than that.
						let tmpFableLog = new libFableLog({ LogStreams: [{ loggertype: 'simpleflatfile', level: 'trace', showtimestamps: false, outputloglinestoconsole: false, outputobjectstoconsole: false, path: TEST_LOG_FILE, Context: 'Busy' }] });
						tmpFableLog.initialize();
						let tmpLogger = tmpFableLog.logStreams[0];

						// A file that is busy after every write, until the test says that it is done
						let tmpWritten = [];
						let fDrain = false;
						tmpLogger.fileWriter.destroy();
						tmpLogger.fileWriter = (
							{
								write: (pText) => { tmpWritten.push(pText); return false; },
								once: (pEvent, fCallback) => { fDrain = fCallback; }
							});

						let tmpText = 'x'.repeat(1000000);
						let tmpExpected = '[info] (Busy): First\n';
						tmpFableLog.info('First');
						for (let i = 0; i < 25; i++)
						{
							tmpExpected += `[info] (Busy): ${i}\n"${tmpText}"\n`;
							tmpFableLog.info(i, tmpText);
						}
						Expect(tmpWritten).to.deep.equal(['[info] (Busy): First\n']);

						fDrain();
						Expect(Math.max.apply(null, tmpWritten.map((pText) => { return pText.length; }))).to.be.lessThan(12000000);
						Expect(tmpWritten.join('') === tmpExpected).to.equal(true);

						// Everything has been handed over, so the next line only waits for the file
						Expect(tmpLogger.logLineStrings.length).to.equal(0);
						let tmpWriteCount = tmpWritten.length;
						tmpFableLog.info('Last');
						Expect(tmpWritten.length).to.equal(tmpWriteCount);
						fDrain();
						Expect(tmpWritten[tmpWritten.length - 1]).to.equal('[info] (Busy): Last\n');
					}
				);
			}
		);

		suite
		(
			'Custom Loggers',
			function()
			{
				test
				(
					'a logger can use the same function for its objects',
					function()
					{
						let tmpLogger = new libFableLog.LogProviderBase({});
						Expect(tmpLogger.stringifyObject({ Value: 1 })).to.equal('{"Value":1}');
						Expect(tmpLogger.stringifyObject({ Value: 1 }, 2)).to.equal('{\n  "Value": 1\n}');
						Expect(tmpLogger.stringifyObject(buildCircularObject(), 2)).to.match(/^\[Object not printed: /);
						Expect(tmpLogger.stringifyObject(undefined)).to.equal(undefined);
					}
				);
			}
		);
	}
);
