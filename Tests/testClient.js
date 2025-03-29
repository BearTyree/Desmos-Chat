// copied from cloudflare documentation

// const websocket = new WebSocket('ws://127.0.0.1:8787/api/room/bear6/websocket');
// websocket.addEventListener('message', (event) => {
// 	console.log('Message received from server');
// 	console.log(event.data);
// });

// websocket.addEventListener('open', () => {
// 	console.log('WebSocket connection is open');
// 	websocket.send('MESSAGE');
// });
// async function test() {
// 	let response = await fetch('http://127.0.0.1:8787/api/signup', {
// 		headers: { 'content-type': 'application/json' },
// 		method: 'POST',
// 		body: JSON.stringify({ username: 'boomboomboom', password: 'sdfsfd' }),
// 	});
// 	let text = await response.text();
// 	console.log(text);
// 	return text;
// }

async function test() {
	let response = await fetch('http://127.0.0.1:8787/api/login', {
		headers: { 'content-type': 'application/json' },
		method: 'POST',
		body: JSON.stringify({ username: 'boomboomboom', password: 'sdfsfd' }),
	});
	let text = await response.text();
	console.log(text);
	return text;
}

async function testTwo() {
	let response = await fetch('http://127.0.0.1:8787/api/newToken', {
		headers: { 'content-type': 'application/json' },
		method: 'POST',
		body: JSON.stringify({ token: await test() }),
	});
	let text = await response.text();
	return text;
}

async function testThree() {
	let response = await fetch('http://127.0.0.1:8787/api/room/main/claim/', {
		headers: { Authorization: `Bearer ${await testTwo()}` },
		method: 'GET',
	});
	let text = await response.text();
	console.log(text);
	return;
}

async function testFour() {
	await testThree();
	let response = await fetch('http://127.0.0.1:8787/api/room/main/setPassword/', {
		headers: { Authorization: `Bearer ${await testTwo()}`, 'content-type': 'application/json' },
		body: JSON.stringify({ password: 'chat' }),
		method: 'POST',
	});
	let text = await response.text();
	console.log(text);
}

testFour();
