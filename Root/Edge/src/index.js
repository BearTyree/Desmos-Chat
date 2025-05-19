import { DurableObject } from 'cloudflare:workers';
import {
	generateAccessToken,
	checkPassword,
	addUser,
	verifyToken,
	addRoom,
	hash,
	generateRoomAccessToken,
	verifyRoomToken,
} from './Controllers/authController';

const corsHeaders = {
	'Access-Control-Allow-Origin': '*', // or set this to a specific domain
	'Access-Control-Allow-Methods': 'GET,HEAD,POST,OPTIONS',
	'Access-Control-Max-Age': '86400',
	'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export default {
	async fetch(request, env) {
		if (request.method == 'OPTIONS') {
			return new Response(null, { headers: corsHeaders });
		}
		const url = new URL(request.url);

		let path = url.pathname.slice(1).split('/');

		if (!path[0]) {
			return env.ASSETS.fetch(request);
		}

		switch (path[0]) {
			case 'api':
				return handleApiRequest(path.slice(1), request, env);
			default:
				return new Response('Not found', { status: 404, headers: corsHeaders });
		}
	},
};

async function handleApiRequest(path, request, env) {
	switch (path[0]) {
		case 'room': {
			let name = path[1];

			if (!name) {
				return new Response('Not found', { status: 404, headers: corsHeaders });
			}

			let id = env.CHAT_ROOM.idFromName(name);
			let chatRoomObject = env.CHAT_ROOM.get(id);

			let newUrl = new URL(request.url);
			newUrl.pathname = path.slice(2).join('/');
			if (path[2] == 'websocket') {
				return chatRoomObject.fetch(request);
			}

			return chatRoomObject.handleObjectRequest(request, name);
		}

		case 'login': {
			if (request.method !== 'POST') {
				return new Response('Gotta use a POST request bro', { status: 405, headers: corsHeaders });
			}

			let { username, password } = await request.json();

			let verified = await checkPassword(username, password, env);

			if (!verified) {
				return new Response('I made that bish famoussss', { status: 401, headers: corsHeaders });
			}

			if (verified.err) {
				return new Response(verified.err, { status: 401, headers: corsHeaders });
			}

			return new Response(await generateAccessToken(username, env), { headers: corsHeaders });
		}

		case 'signup': {
			if (request.method !== 'POST') {
				return new Response('Gotta use a POST request bro', { status: 405, headers: corsHeaders });
			}

			let { username, password } = await request.json();

			let succesful = await addUser(username, password, env);

			if (!succesful) {
				return new Response('how did it even get here?', { status: 401, headers: corsHeaders });
			}

			if (succesful.err) {
				return new Response(succesful.err, { status: 401, headers: corsHeaders });
			}

			return new Response(await generateAccessToken(username, env), { headers: corsHeaders });
		}

		case 'newToken': {
			if (request.method !== 'POST') {
				return new Response('Gotta use a POST request bro', { status: 405, headers: corsHeaders });
			}

			let { token } = await request.json();

			let username = await verifyToken(token, env);

			if (!username || username.err) {
				return new Response('the raiinnnn', { status: 401, headers: corsHeaders });
			}

			return new Response(await generateAccessToken(username, env), { headers: corsHeaders });
		}
		default:
			return new Response('Not found', { status: 404, headers: corsHeaders });
	}
}

export class ChatRoom extends DurableObject {
	constructor(state, env) {
		super(state, env);
		this.env = env;
		this.state = state;
		this.storage = state.storage;
		this.clients = new Map();
		this.state.getWebSockets().forEach((webSocket) => {
			let meta = webSocket.deserializeAttachment();
			if (!meta) {
				meta = {}; // or handle the null case as needed
			}
			this.clients.set(webSocket, meta);
		});
		this.messages = [];
		this.state.blockConcurrencyWhile(async () => {
			this.passwordHash = await this.storage.get('passwordHash');
		});
		this.state.blockConcurrencyWhile(async () => {
			console.log(this.messages);
			this.messages = await this.addMessageHistory();
		});
	}

	async addMessageHistory() {
		console.log('adding message history');
		const messageCount = (await this.storage.get('messageCount')) || 0;
		console.log(messageCount);
		let loadedMessages = [];
		for (let i = messageCount > 51 ? messageCount - 49 : 1; i <= messageCount; i++) {
			const message = await this.storage.get(`message ${i}`);
			if (message) {
				loadedMessages.push(message);
			}
		}
		return loadedMessages;
	}

	async fetch(request) {
		if ((await this.state.storage.get('exists')) !== true) {
			return new Response('no saved graphs', { status: 404 });
		}

		if (request.headers.get('Upgrade') != 'websocket') {
			return new Response('expected websocket', { status: 400 });
		}

		let pair = new WebSocketPair();
		const url = new URL(request.url);

		let path = url.pathname.slice(1).split('/');

		if (path[path.length - 1] == 'reconnect') {
			await this.handleSession(pair[1], true);
			return new Response(null, { status: 101, webSocket: pair[0] });
		}
		await this.handleSession(pair[1]);

		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	async handleObjectRequest(request, name) {
		let url = new URL(request.url);
		let path = url.pathname
			.split('/')
			.slice(4)
			.filter((p) => p != '');

		switch (path[0]) {
			case 'claim': {
				if ((await this.state.storage.get('exists')) == true) {
					return new Response('thats not yours king', { status: 404, headers: corsHeaders });
				}

				const headers = request.headers;

				const token = headers.get('Authorization').replace('Bearer ', '');

				let username = await verifyToken(token, this.env);

				if (!username || username.err) {
					return new Response('error', { status: 401, headers: corsHeaders });
				}

				await this.state.storage.put('exists', true);
				await this.state.storage.put('owner', username);

				let exists = await this.state.storage.get('exists');
				let owner = await this.state.storage.get('owner');
				let logged;
				try {
					logged = await addRoom(name, this.state.id, username, this.env);
				} catch (error) {
					try {
						await this.state.storage.put('exists', false);
						await this.state.storage.delete('owner');
					} catch (e) {
						return new Response('couldnt set storage 1' + e, { status: 500, headers: corsHeaders });
					}

					return new Response('couldnt set storage 2' + error, { status: 500, headers: corsHeaders });
				}

				if (!exists || !owner || !logged) {
					await this.state.storage.put('exists', false);
					await this.state.storage.put('owner', undefined);
					return new Response('couldnt set storage 3', { status: 500, headers: corsHeaders });
				}

				return new Response('all yours king', { status: 200, headers: corsHeaders });
			}

			case 'setPassword': {
				const headers = request.headers;

				const token = headers.get('Authorization').replace('Bearer ', '');

				let username = await verifyToken(token, this.env);

				if (username !== (await this.storage.get('owner'))) {
					return new Response('thats not yours');
				}

				const { password } = await request.json();

				const passwordHash = await hash(password);

				await this.storage.put('passwordHash', passwordHash);

				this.passwordHash = passwordHash;

				return new Response('all good', { status: 200, headers: corsHeaders });
			}

			default:
				return new Response('Not found', { status: 404, headers: corsHeaders });
		}
	}

	async handleSession(ws, reconnect) {
		if (reconnect) {
			this.state.acceptWebSocket(ws);
			return;
		}
		this.state.acceptWebSocket(ws);

		if (await this.storage.get('passwordHash')) {
			ws.send(JSON.stringify({ eventType: 'enterPassword', data: [''] }));
			return;
		}
		ws.send(JSON.stringify({ eventType: 'event', data: ['joined room'] }));
		ws.send(JSON.stringify({ eventType: 'message history', data: [this.messages.slice(this.messages.length - 50)] }));
		console.log(this.messages.length);
	}
	async closeOrErrorHandler(webSocket) {
		this.clients.delete(webSocket);
		webSocket.close();
	}

	async webSocketClose(webSocket, code, reason, wasClean) {
		console.log('WebSocket closed:', code, reason, wasClean);
		this.closeOrErrorHandler(webSocket);
	}

	async webSocketError(webSocket, error) {
		console.error('WebSocket error:', error);
		this.closeOrErrorHandler(webSocket);
	}

	async webSocketMessage(ws, message) {
		const json = JSON.parse(message);
		const event = json.event;
		let data = json.args;

		switch (event) {
			case 'username': {
				let verified = await verifyRoomToken(data[1], this.env);
				if (!verified || verified.err) {
					ws.close(1000, JSON.stringify(verified));
					return;
				}
				if (this.clients.has(ws)) {
					ws.close(1000, 'already connected');
					return;
				}
				if (verified !== this.state.id.toString()) {
					ws.close(1000, 'invalid token');
					return;
				}
				this.clients.set(ws, { name: data[0] });
				ws.serializeAttachment({ name: data[0] });
				ws.send(JSON.stringify({ eventType: 'connection', data: ['all good'] }));
				console.log('Client connected:', data[0], 'reconnect:', data[2]);
				break;
			}

			case 'message': {
				if (!this.clients.has(ws)) {
					ws.close(1000, 'not connected');
					return;
				}
				if (this.clients.get(ws).name === undefined) {
					ws.close(1000, 'not connected');
					return;
				}

				if (data[1].length > 100) {
					ws.send(JSON.stringify({ eventType: 'message', data: ['Server', 'message too long ' + data[1]] + ' message too long' }));
					return;
				}

				this.messages.push({ username: data[0], text: data[1] });

				let sendPromises = Array.from(this.clients.keys()).map((client) =>
					client.send(JSON.stringify({ eventType: 'message', data: [...data] }))
				);
				await Promise.all([
					this.storage.put(`message ${this.messages.length}`, { username: data[0], text: data[1] }),
					this.storage.put('messageCount', this.messages.length),
				]);
				console.log(await this.storage.get('messageCount'));
				Promise.all(sendPromises)
					.then(() => {
						console.log('All messages sent successfully.');
					})
					.catch((error) => {
						console.error('Error sending messages:', error);
					});
				break;
			}

			case 'password': {
				let password = data[0];

				if ((await hash(password)) !== this.passwordHash) {
					ws.close(1000, 'wrong password');
					break;
				}
				ws.send(JSON.stringify({ eventType: 'event', data: ['joined room'] }));
				ws.send(
					JSON.stringify({
						eventType: 'message history',
						data: [this.messages.slice(this.messages.length > 50 ? this.messages.length - 50 : 0)],
					})
				);
				ws.send(JSON.stringify({ eventType: 'token', data: [await generateRoomAccessToken(this.state.id, this.env)] }));
				break;
			}
		}
	}
}
