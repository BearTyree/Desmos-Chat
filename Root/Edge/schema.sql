CREATE TABLE IF NOT EXISTS Users (UserID TEXT, UserName TEXT, PasswordHash TEXT, PasswordSalt TEXT);
CREATE TABLE IF NOT EXISTS Rooms (RoomName TEXT, RoomID TEXT, OwnerID TEXT);
-- INSERT INTO Users (UserID, UserName, PasswordHash, PasswordSalt) VALUES ('03c92f2812f0a632ceaa401106e35cf834e8bc03b6d65e13d91739cd323701cb', 'testusernamesda', 'adfsadsfgdf', 'saltaltalt');
