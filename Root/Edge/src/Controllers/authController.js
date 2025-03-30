import jwt from '@tsndr/cloudflare-worker-jwt';

export async function generateAccessToken(username, env) {
	return await jwt.sign(
		{
			username,
			exp: Math.floor(Date.now() / 1000) + 2 * (60 * 60), // Expires: Now + 2h
		},
		env.TOKEN_SECRET
	);
}

export async function generateRoomAccessToken(roomId, env) {
	return await jwt.sign(
		{
			roomId: roomId.toString(),
			exp: Math.floor(Date.now() / 1000) + 2 * (60 * 60), // Expires: Now + 2h
		},
		env.TOKEN_SECRET
	);
}

export async function checkPassword(username, password, env) {
	let userID = await hash(username);

	const stmt = await env.DB.prepare(`SELECT * FROM Users WHERE UserID = ?`).bind(userID).all();

	let salt = await stmt.results[0]['PasswordSalt'];
	let passwordHash = await stmt.results[0]['PasswordHash'];
	let possiblePasswordHash = await hash(password + salt);

	if (possiblePasswordHash !== passwordHash) {
		return { err: 'In new york I milly rock' };
	}

	return true;
}

export async function addUser(username, password, env) {
	let userID = await hash(username);

	const usersStmt = await env.DB.prepare(`SELECT * FROM Users WHERE UserID = ?`).bind(userID).all();

	let users = usersStmt.results.length;

	if (users > 0) {
		return { err: 'Yo pierre you wanna come out here?' };
	}

	const arrayBuffer = new Uint8Array(16);
	crypto.getRandomValues(arrayBuffer);
	let salt = Array.from(arrayBuffer, (byte) => byte.toString(16).padStart(2, '0')).join('');

	let hashedPassword = await hash(password + salt);

	const addUserStmt = await env.DB.prepare(`INSERT INTO Users (UserID, UserName, PasswordHash, PasswordSalt) VALUES (?, ?, ?, ?)`)
		.bind(userID, username, hashedPassword, salt)
		.run();

	if (!addUserStmt.success) {
		return { err: 'Im on tonight, you know my hips dont lie' };
	}

	return addUserStmt;
}

export async function verifyToken(token, env) {
	const verifiedToken = await jwt.verify(token, env.TOKEN_SECRET);

	if (!verifiedToken) return { err: 'In the kitchen wrist twistin like a stir fry' };

	const { payload } = verifiedToken;
	if (payload.exp < Math.floor(Date.now() / 1000)) {
		return { err: 'Token expired' };
	}
	return payload.username;
}

export async function verifyRoomToken(token, env) {
	const verifiedToken = await jwt.verify(token, env.TOKEN_SECRET);

	if (!verifiedToken) return { err: 'In the kitchen wrist twistin like a stir fry' };

	const { payload } = verifiedToken;
	if (payload.exp < Math.floor(Date.now() / 1000)) {
		return { err: 'Token expired' };
	}
	console.log(payload);
	return payload.roomId;
}

export async function addRoom(roomName, roomID, username, env) {
	console.log(roomID);

	const stmt = await env.DB.prepare(`INSERT INTO Rooms (RoomName, RoomID, OwnerID) VALUES (?, ?, ?)`)
		.bind(roomName, roomID.toString(), await hash(username))
		.run();

	return await stmt.success;
}

export async function hash(text) {
	const textEncoded = new TextEncoder().encode(text);

	const digest = await crypto.subtle.digest(
		{
			name: 'SHA-256',
		},
		textEncoded
	);

	const hashArray = Array.from(new Uint8Array(digest)); // convert buffer to byte array
	const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join(''); // convert bytes to hex string

	return hashHex;
}
