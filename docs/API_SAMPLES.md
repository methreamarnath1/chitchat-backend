# ChitChat API Samples (v2)

Real request and response pairs recorded from a running ChitChat backend. Every example is produced by `scripts/generate-samples.js`, so the shapes match the code as it stands. Regenerate the file after backend changes.

- Generated: 2026-12-09T05:31:22.345Z
- Server: `http://localhost:5077`
- Ids and timestamps come from this recorded run. Your ids will differ.
- Tokens are shown as `<JWT>`. Replace them with a real token from `POST /auth/login`.
- Recorded with local-disk storage. With Cloudinary configured, avatar and group picture URLs are full `https://res.cloudinary.com/...` URLs and `/api/media/...` answers with a 302 redirect to a signed URL.
- Not recorded: `429 Too Many Requests`, because it needs many rapid requests, and `500`, because it cannot be triggered safely. Both are described in the main guide. Giphy search success is shown as a format example because it needs a Giphy key.
- Long lists (messages) are cut to a few items for readability, and long WebRTC SDP strings are shortened.

## Test accounts used in this run

| Name | Email | Phone | Password | Id | Role |
|---|---|---|---|---|---|
| Amar Sample (alice) | alice@example.com | +919827459301 | Password123 | 6b18e7a38d12b4218d2cb9a2 | admin (promoted for this run) |
| Rohan Sample (bob) | bob@example.com | +919827459302 | Password123 | 6b18e7a38d12b4218d2cb9a9 | user |
| Priya Sample (carol) | carol@example.com | +919827459303 | Password123 | 6b18e7a38d12b4218d2cb9ad | user |
| Kiran Sample (dave) | dave@example.com | +919827459304 | Password123 | 6b18e7a48d12b4218d2cb9b1 | user, disabled during the run |

## Contents

1. [Health](#health)
2. [Authentication](#authentication)
3. [Users and profile](#users-and-profile)
4. [Contacts](#contacts)
5. [Private conversations](#private-conversations)
6. [Realtime (Socket.IO)](#realtime-socketio)
7. [Messages (REST)](#messages-rest)
8. [Notifications](#notifications)
9. [Read receipts](#read-receipts)
10. [Media](#media)
11. [Groups](#groups)
12. [Status updates (24-hour stories)](#status-updates-24hour-stories)
13. [Voice and video calls](#voice-and-video-calls)
14. [Admin (optional)](#admin-optional)
15. [Logout and disconnect](#logout-and-disconnect)
16. [Socket.IO events summary](#socketio-events-summary)

## Health

Public endpoint for status checks. No token needed.

### 1. Health check

`GET /health` · no token

Use this for a connection indicator.

Response: **HTTP 200**

```json
{
  "success": true,
  "status": "ok",
  "database": "connected",
  "onlineUsers": 0,
  "uptimeSeconds": 3
}
```

## Authentication

Register, log in and identify the current user. Passwords are never returned. **Every account has a unique phone number** (stored as E.164, for example `+919876543210`).

### 2. Register a new user

`POST /auth/register` · no token

Request body:
```json
{
  "name": "Amar Sample",
  "email": "alice@example.com",
  "phone": "+919827459301",
  "password": "Password123"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Registration successful",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "email": "alice@example.com",
      "phone": "+919827459301",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.027Z",
      "updatedAt": "2026-12-09T05:31:15.027Z"
    }
  }
}
```

### 3. Register with an email that already exists

`POST /auth/register` · no token

Request body:
```json
{
  "name": "Amar Sample",
  "email": "alice@example.com",
  "phone": "+919827459399",
  "password": "Password123"
}
```

Response: **HTTP 409**

```json
{
  "success": false,
  "message": "An account with this email already exists"
}
```

### 4. Register with a phone number that already exists

`POST /auth/register` · no token

The same number typed with spaces or dashes is also rejected, because it is normalised first.

Request body:
```json
{
  "name": "Amar Sample",
  "email": "other@example.com",
  "phone": "+919827459301",
  "password": "Password123"
}
```

Response: **HTTP 409**

```json
{
  "success": false,
  "message": "An account with this phone number already exists"
}
```

### 5. Register with invalid fields

`POST /auth/register` · no token

Request body:
```json
{
  "name": "A",
  "email": "not-an-email",
  "phone": "123",
  "password": "short"
}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "name",
      "message": "Name must be at least 2 characters"
    },
    {
      "field": "email",
      "message": "Enter a valid email address"
    },
    {
      "field": "password",
      "message": "Password must be at least 8 characters"
    }
  ]
}
```

### 6. Register with a missing phone number

`POST /auth/register` · no token

Request body:
```json
{
  "name": "No Phone",
  "email": "nophone@example.com",
  "password": "Password123"
}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "phone",
      "message": "Required"
    }
  ]
}
```

### 7. Register with a local number plus country code

`POST /auth/register` · no token

The server drops the leading 0 and stores `+91...`. Sending `phone` already in `+<country><number>` form works too.

Request body:
```json
{
  "name": "Rohan Sample",
  "email": "bob@example.com",
  "phone": "09827459302",
  "password": "Password123",
  "countryCode": "+91"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Registration successful",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "email": "bob@example.com",
      "phone": "+919827459302",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.405Z",
      "updatedAt": "2026-12-09T05:31:15.405Z"
    }
  }
}
```

### 8. Register a third user

`POST /auth/register` · no token

Request body:
```json
{
  "name": "Priya Sample",
  "email": "carol@example.com",
  "phone": "+919827459303",
  "password": "Password123"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Registration successful",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9ad",
      "name": "Priya Sample",
      "email": "carol@example.com",
      "phone": "+919827459303",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.764Z",
      "updatedAt": "2026-12-09T05:31:15.764Z"
    }
  }
}
```

### 9. Register a fourth user

`POST /auth/register` · no token

Request body:
```json
{
  "name": "Kiran Sample",
  "email": "dave@example.com",
  "phone": "+919827459304",
  "password": "Password123"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Registration successful",
  "data": {
    "user": {
      "id": "6b18e7a48d12b4218d2cb9b1",
      "name": "Kiran Sample",
      "email": "dave@example.com",
      "phone": "+919827459304",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:16.124Z",
      "updatedAt": "2026-12-09T05:31:16.124Z"
    }
  }
}
```

### 10. Log in with email

`POST /auth/login` · no token

`identifier` is an email or a phone number. The older `{ "email", "password" }` body still works.

Request body:
```json
{
  "identifier": "alice@example.com",
  "password": "Password123"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "token": "<JWT>",
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "email": "alice@example.com",
      "phone": "+919827459301",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.027Z",
      "updatedAt": "2026-12-09T05:31:15.027Z"
    }
  }
}
```

### 11. Log in with phone number

`POST /auth/login` · no token

Request body:
```json
{
  "identifier": "+919827459302",
  "password": "Password123"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "token": "<JWT>",
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "email": "bob@example.com",
      "phone": "+919827459302",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.405Z",
      "updatedAt": "2026-12-09T05:31:15.405Z"
    }
  }
}
```

### 12. Log in with a wrong password

`POST /auth/login` · no token

Request body:
```json
{
  "identifier": "alice@example.com",
  "password": "WrongPassword1"
}
```

Response: **HTTP 401**

```json
{
  "success": false,
  "message": "Invalid email, phone number or password"
}
```

### 13. Current user

`GET /auth/me` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "email": "alice@example.com",
      "phone": "+919827459301",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.027Z",
      "updatedAt": "2026-12-09T05:31:15.027Z"
    }
  }
}
```

### 14. Current user without a token

`GET /auth/me` · no token

Response: **HTTP 401**

```json
{
  "success": false,
  "message": "Authentication required"
}
```

### 15. Current user with an invalid token

`GET /auth/me` · Bearer token

Response: **HTTP 401**

```json
{
  "success": false,
  "message": "Invalid or expired token"
}
```

## Users and profile

Search, view and update users. Profile pictures use multipart upload. Public users never contain email or phone.

### 16. Search users by name

`GET /users/search?q=rohan` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "users": [
      {
        "id": "6b18e7a38d12b4218d2cb9a9",
        "name": "Rohan Sample",
        "profileImage": "",
        "statusMessage": "Hey there! I am using ChitChat",
        "online": false,
        "lastSeen": null
      }
    ]
  }
}
```

### 17. Search users by phone digits

`GET /users/search?q=459302` · Bearer token

Four or more digits also match phone numbers. The result still does not include the phone.

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "users": [
      {
        "id": "6b18e7a38d12b4218d2cb9a9",
        "name": "Rohan Sample",
        "profileImage": "",
        "statusMessage": "Hey there! I am using ChitChat",
        "online": false,
        "lastSeen": null
      }
    ]
  }
}
```

### 18. Search with fewer than 2 characters

`GET /users/search?q=r` · Bearer token

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "q",
      "message": "Search needs at least 2 characters"
    }
  ]
}
```

### 19. Get a user with presence

`GET /users/6b18e7a38d12b4218d2cb9a9` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "online": false,
      "lastSeen": null
    }
  }
}
```

### 20. Get a user that does not exist

`GET /users/000000000000000000000000` · Bearer token

Response: **HTTP 404**

```json
{
  "success": false,
  "message": "User not found"
}
```

### 21. Get a user by phone number

`GET /users/by-phone/%2B919827459302` · Bearer token

Encode the `+` as `%2B`. Returns 404 when nobody has this number, or when it is your own.

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "online": false,
      "lastSeen": null
    }
  }
}
```

### 22. Update status message (JSON)

`PUT /users/profile` · Bearer token

Request body:
```json
{
  "statusMessage": "Available for a call after 5"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Profile updated",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "email": "alice@example.com",
      "phone": "+919827459301",
      "profileImage": "",
      "statusMessage": "Available for a call after 5",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.027Z",
      "updatedAt": "2026-12-09T05:31:17.952Z"
    }
  }
}
```

### 23. Update profile picture (multipart)

`PUT /users/profile` · Bearer token

With Cloudinary configured, `profileImage` is a full `https://res.cloudinary.com/...` URL instead of `/uploads/images/...`. Use `assetUrl()` to handle both.

Request (multipart/form-data):
```json
{
  "image": "[file] profile.png (image/png, 70 bytes)"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Profile updated",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "email": "alice@example.com",
      "phone": "+919827459301",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.027Z",
      "updatedAt": "2026-12-09T05:31:17.967Z"
    }
  }
}
```

### 24. Upload a non-image as profile picture (rejected)

`PUT /users/profile` · Bearer token

Request (multipart/form-data):
```json
{
  "image": "[file] notes.txt (text/plain, 12 bytes)"
}
```

Response: **HTTP 415**

```json
{
  "success": false,
  "message": "Unsupported file type"
}
```

### 25. Change phone number to one that is taken (rejected)

`PUT /users/profile` · Bearer token

Request body:
```json
{
  "phone": "+919827459301"
}
```

Response: **HTTP 409**

```json
{
  "success": false,
  "message": "An account with this phone number already exists"
}
```

### 26. Turn off group message notifications

`PUT /users/notification-preferences` · Bearer token

Request body:
```json
{
  "groupMessages": false
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Preferences updated",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "email": "bob@example.com",
      "phone": "+919827459302",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": false
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.405Z",
      "updatedAt": "2026-12-09T05:31:17.989Z"
    }
  }
}
```

### 27. Send empty preferences (rejected)

`PUT /users/notification-preferences` · Bearer token

Request body:
```json
{}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "",
      "message": "Provide at least one preference"
    }
  ]
}
```

### 28. Save the theme (dark mode)

`PUT /users/preferences` · Bearer token

`theme` is `light`, `dark` or `system`. It is returned as `user.preferences.theme` on every self-user response.

Request body:
```json
{
  "theme": "dark"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Preferences updated",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "email": "alice@example.com",
      "phone": "+919827459301",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": true
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "dark"
      },
      "createdAt": "2026-12-09T05:31:15.027Z",
      "updatedAt": "2026-12-09T05:31:18.000Z"
    }
  }
}
```

### 29. Save an invalid theme (rejected)

`PUT /users/preferences` · Bearer token

Request body:
```json
{
  "theme": "neon"
}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "theme",
      "message": "Invalid enum value. Expected 'light' | 'dark' | 'system', received 'neon'"
    }
  ]
}
```

### 30. Hide last seen

`PUT /users/privacy` · Bearer token

Request body:
```json
{
  "showLastSeen": false
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Privacy updated",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "email": "bob@example.com",
      "phone": "+919827459302",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": false
      },
      "privacy": {
        "showLastSeen": false
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.405Z",
      "updatedAt": "2026-12-09T05:31:18.013Z"
    }
  }
}
```

### 31. Show last seen again

`PUT /users/privacy` · Bearer token

Request body:
```json
{
  "showLastSeen": true
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Privacy updated",
  "data": {
    "user": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "email": "bob@example.com",
      "phone": "+919827459302",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat",
      "role": "user",
      "notificationPreferences": {
        "messages": true,
        "groupMessages": false
      },
      "privacy": {
        "showLastSeen": true
      },
      "preferences": {
        "theme": "system"
      },
      "createdAt": "2026-12-09T05:31:15.405Z",
      "updatedAt": "2026-12-09T05:31:18.022Z"
    }
  }
}
```

## Contacts

A contact entry is optional. Private chat works with any active user. Contacts can be added by user id or by phone number.

### 32. Add a contact by user id

`POST /contacts` · Bearer token

Request body:
```json
{
  "userId": "6b18e7a38d12b4218d2cb9a9"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Contact added",
  "data": {
    "contact": {
      "contactId": "6b18e7a68d12b4218d2cb9df",
      "userId": "6b18e7a38d12b4218d2cb9a9",
      "addedAt": "2026-12-09T05:31:18.032Z"
    }
  }
}
```

### 33. Add the same contact again

`POST /contacts` · Bearer token

Request body:
```json
{
  "userId": "6b18e7a38d12b4218d2cb9a9"
}
```

Response: **HTTP 409**

```json
{
  "success": false,
  "message": "This user is already in your contacts"
}
```

### 34. Add yourself (rejected)

`POST /contacts` · Bearer token

Request body:
```json
{
  "userId": "6b18e7a38d12b4218d2cb9a2"
}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "You cannot add yourself as a contact"
}
```

### 35. Add a contact by phone number

`POST /contacts` · Bearer token

Request body:
```json
{
  "phone": "+919827459303"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Contact added",
  "data": {
    "contact": {
      "contactId": "6b18e7a68d12b4218d2cb9e9",
      "userId": "6b18e7a38d12b4218d2cb9ad",
      "addedAt": "2026-12-09T05:31:18.052Z"
    }
  }
}
```

### 36. Add a phone number nobody has (rejected)

`POST /contacts` · Bearer token

Request body:
```json
{
  "phone": "+19999999999"
}
```

Response: **HTTP 404**

```json
{
  "success": false,
  "message": "User not found"
}
```

### 37. List contacts

`GET /contacts` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "contacts": [
      {
        "contactId": "6b18e7a68d12b4218d2cb9e9",
        "user": {
          "id": "6b18e7a38d12b4218d2cb9ad",
          "name": "Priya Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        },
        "addedAt": "2026-12-09T05:31:18.052Z"
      },
      {
        "contactId": "6b18e7a68d12b4218d2cb9df",
        "user": {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        },
        "addedAt": "2026-12-09T05:31:18.032Z"
      }
    ]
  }
}
```

### 38. Find which phone numbers have an account

`POST /contacts/match` · Bearer token

Send up to 500 numbers. Only numbers with an account come back. The numbers are not stored.

Request body:
```json
{
  "phones": [
    "+919827459302",
    "+919827459304",
    "+10000000000"
  ]
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "matches": [
      {
        "phone": "+919827459302",
        "isContact": true,
        "user": {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      },
      {
        "phone": "+919827459304",
        "isContact": false,
        "user": {
          "id": "6b18e7a48d12b4218d2cb9b1",
          "name": "Kiran Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      }
    ]
  }
}
```

### 39. Remove a contact (uses the contact record id)

`DELETE /contacts/6b18e7a68d12b4218d2cb9df` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Contact removed"
}
```

### 40. Add the contact back

`POST /contacts` · Bearer token

Request body:
```json
{
  "userId": "6b18e7a38d12b4218d2cb9a9"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Contact added",
  "data": {
    "contact": {
      "contactId": "6b18e7a68d12b4218d2cb9f8",
      "userId": "6b18e7a38d12b4218d2cb9a9",
      "addedAt": "2026-12-09T05:31:18.086Z"
    }
  }
}
```

## Private conversations

Creating a private conversation is idempotent for a pair of users. It can be started with a user id or a phone number.

### 41. Start a private conversation

`POST /conversations/private` · Bearer token

Request body:
```json
{
  "userId": "6b18e7a38d12b4218d2cb9a9"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cb9fd",
      "type": "private",
      "name": "Rohan Sample",
      "description": "",
      "image": "",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": false,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      ],
      "otherUser": {
        "id": "6b18e7a38d12b4218d2cb9a9",
        "name": "Rohan Sample",
        "profileImage": "",
        "statusMessage": "Hey there! I am using ChitChat",
        "online": false,
        "lastSeen": null
      },
      "admins": [],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": null,
      "lastMessageAt": null,
      "unreadCount": 0,
      "createdAt": "2026-12-09T05:31:18.096Z",
      "updatedAt": "2026-12-09T05:31:18.096Z"
    }
  }
}
```

### 42. Start the same conversation again (by phone number)

`POST /conversations/private` · Bearer token

Request body:
```json
{
  "phone": "+919827459302"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cb9fd",
      "type": "private",
      "name": "Rohan Sample",
      "description": "",
      "image": "",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": false,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      ],
      "otherUser": {
        "id": "6b18e7a38d12b4218d2cb9a9",
        "name": "Rohan Sample",
        "profileImage": "",
        "statusMessage": "Hey there! I am using ChitChat",
        "online": false,
        "lastSeen": null
      },
      "admins": [],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": null,
      "lastMessageAt": null,
      "unreadCount": 0,
      "createdAt": "2026-12-09T05:31:18.096Z",
      "updatedAt": "2026-12-09T05:31:18.096Z"
    }
  }
}
```

### 43. List conversations

`GET /conversations` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "conversations": [
      {
        "id": "6b18e7a68d12b4218d2cb9fd",
        "type": "private",
        "name": "Rohan Sample",
        "description": "",
        "image": "",
        "participants": [
          {
            "id": "6b18e7a38d12b4218d2cb9a2",
            "name": "Amar Sample",
            "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
            "statusMessage": "Available for a call after 5",
            "online": false,
            "lastSeen": null
          },
          {
            "id": "6b18e7a38d12b4218d2cb9a9",
            "name": "Rohan Sample",
            "profileImage": "",
            "statusMessage": "Hey there! I am using ChitChat",
            "online": false,
            "lastSeen": null
          }
        ],
        "otherUser": {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        },
        "admins": [],
        "createdBy": "6b18e7a38d12b4218d2cb9a2",
        "lastMessage": null,
        "lastMessageAt": null,
        "unreadCount": 0,
        "createdAt": "2026-12-09T05:31:18.096Z",
        "updatedAt": "2026-12-09T05:31:18.096Z"
      }
    ]
  }
}
```

### 44. Get one conversation

`GET /conversations/6b18e7a68d12b4218d2cb9fd` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cb9fd",
      "type": "private",
      "name": "Amar Sample",
      "description": "",
      "image": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": false,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      ],
      "otherUser": {
        "id": "6b18e7a38d12b4218d2cb9a2",
        "name": "Amar Sample",
        "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
        "statusMessage": "Available for a call after 5",
        "online": false,
        "lastSeen": null
      },
      "admins": [],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": null,
      "lastMessageAt": null,
      "unreadCount": 0,
      "createdAt": "2026-12-09T05:31:18.096Z",
      "updatedAt": "2026-12-09T05:31:18.096Z"
    }
  }
}
```

### 45. Get a conversation you are not part of (404)

`GET /conversations/6b18e7a68d12b4218d2cb9fd` · Bearer token

Response: **HTTP 404**

```json
{
  "success": false,
  "message": "Conversation not found"
}
```

## Realtime (Socket.IO)

Clients connect with a token in the handshake. Acknowledgements and events are recorded.

### 46. Connect with an invalid token

Handshake with token `invalid-token` is refused. The client receives a `connect_error` event:

```json
{
  "message": "UNAUTHORIZED"
}
```

### 47. A conversation partner comes online

Client `alice` receives `user_online`

Rohan connected after Amar.

Payload:
```json
{
  "userId": "6b18e7a38d12b4218d2cb9a9"
}
```

### 48. Join a conversation you belong to

Client `alice` emits `join_conversation`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "conversationId": "6b18e7a68d12b4218d2cb9fd"
}
```

### 49. Join the same conversation as Rohan

Client `bob` emits `join_conversation`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "conversationId": "6b18e7a68d12b4218d2cb9fd"
}
```

### 50. Join a conversation you are not part of

Client `carol` emits `join_conversation`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd"
}
```

Acknowledgement:
```json
{
  "ok": false,
  "error": {
    "status": 404,
    "message": "Conversation not found"
  }
}
```

### 51. Send a message in realtime

Client `alice` emits `send_message`

Rohan receives `new_message`, and Amar receives `message_delivered` because Rohan was online.

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "content": "Are we still on for 6 PM?",
  "clientMessageId": "640df2f6-05af-45a9-8ce4-3243e8e1c4eb"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "message": {
    "id": "6b18e7a68d12b4218d2cba19",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "sender": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "messageType": "text",
    "content": "Are we still on for 6 PM?",
    "media": null,
    "call": null,
    "status": "sent",
    "deliveredTo": [],
    "readBy": [],
    "clientMessageId": "640df2f6-05af-45a9-8ce4-3243e8e1c4eb",
    "createdAt": "2026-12-09T05:31:18.177Z",
    "updatedAt": "2026-12-09T05:31:18.177Z"
  },
  "duplicate": false
}
```

### 52. Receive a new message

Client `bob` receives `new_message`

Payload:
```json
{
  "id": "6b18e7a68d12b4218d2cba19",
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "sender": {
    "id": "6b18e7a38d12b4218d2cb9a2",
    "name": "Amar Sample",
    "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
    "statusMessage": "Available for a call after 5"
  },
  "messageType": "text",
  "content": "Are we still on for 6 PM?",
  "media": null,
  "call": null,
  "status": "sent",
  "deliveredTo": [],
  "readBy": [],
  "clientMessageId": "640df2f6-05af-45a9-8ce4-3243e8e1c4eb",
  "createdAt": "2026-12-09T05:31:18.177Z",
  "updatedAt": "2026-12-09T05:31:18.177Z"
}
```

### 53. Message delivered receipt

Client `alice` receives `message_delivered`

Payload:
```json
{
  "messageId": "6b18e7a68d12b4218d2cba19",
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "deliveredTo": [
    "6b18e7a38d12b4218d2cb9a9"
  ],
  "status": "delivered"
}
```

### 54. Unread counter changed

Client `bob` receives `unread_updated`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "unreadCount": 1
}
```

### 55. In-app notification

Client `bob` receives `notification`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "messageId": "6b18e7a68d12b4218d2cba19",
  "type": "message",
  "content": "Amar Sample: Are we still on for 6 PM?"
}
```

### 56. Send a GIF in realtime

Client `alice` emits `send_message`

GIF messages are small JSON and can use the socket. Voice and video messages are files, so they use the REST endpoint.

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "messageType": "gif",
  "gifUrl": "https://media1.giphy.com/media/abc123/giphy.gif",
  "gifPreviewUrl": "https://media1.giphy.com/media/abc123/200_s.gif",
  "gifTitle": "waving",
  "clientMessageId": "8d3dbd1a-dc09-437d-93c5-732971e3a08a"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "message": {
    "id": "6b18e7a68d12b4218d2cba25",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "sender": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "messageType": "gif",
    "content": "",
    "media": {
      "url": "https://media1.giphy.com/media/abc123/giphy.gif",
      "name": "waving",
      "size": 0,
      "mimeType": "image/gif",
      "previewUrl": "https://media1.giphy.com/media/abc123/200_s.gif"
    },
    "call": null,
    "status": "sent",
    "deliveredTo": [],
    "readBy": [],
    "clientMessageId": "8d3dbd1a-dc09-437d-93c5-732971e3a08a",
    "createdAt": "2026-12-09T05:31:18.204Z",
    "updatedAt": "2026-12-09T05:31:18.204Z"
  },
  "duplicate": false
}
```

### 57. Start typing

Client `alice` emits `typing`

No acknowledgement. Rohan receives `user_typing`.

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "isTyping": true
}
```

Acknowledgement:
```json
"no acknowledgement (fire and forget)"
```

### 58. Typing indicator received

Client `bob` receives `user_typing`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "userId": "6b18e7a38d12b4218d2cb9a2",
  "isTyping": true
}
```

### 59. Mark the conversation as read in realtime

Client `bob` emits `mark_read`

Amar receives `message_read`, and Rohan receives `conversation_read` on his other devices.

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "readCount": 2,
  "messageIds": [
    "6b18e7a68d12b4218d2cba19",
    "6b18e7a68d12b4218d2cba25"
  ]
}
```

### 60. Read receipt received

Client `alice` receives `message_read`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "readerId": "6b18e7a38d12b4218d2cb9a9",
  "messageIds": [
    "6b18e7a68d12b4218d2cba19",
    "6b18e7a68d12b4218d2cba25"
  ]
}
```

### 61. Conversation read on another device

Client `bob` receives `conversation_read`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "unreadCount": 0
}
```

## Messages (REST)

Send, validate and load messages over HTTP. The results match the socket path. Message types: `text`, `image`, `file`, `gif`, `audio` (voice message), `video`, `call`.

### 62. Send a text message

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request body:
```json
{
  "content": "Bring the project files",
  "clientMessageId": "eb266a08-b3e5-4cdd-8383-d4c073590c06"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cba3a",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a2",
        "name": "Amar Sample",
        "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
        "statusMessage": "Available for a call after 5"
      },
      "messageType": "text",
      "content": "Bring the project files",
      "media": null,
      "call": null,
      "status": "sent",
      "deliveredTo": [],
      "readBy": [],
      "clientMessageId": "eb266a08-b3e5-4cdd-8383-d4c073590c06",
      "createdAt": "2026-12-09T05:31:18.252Z",
      "updatedAt": "2026-12-09T05:31:18.252Z"
    },
    "duplicate": false
  }
}
```

### 63. Retry the same message with the same clientMessageId

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

The server returns the stored message instead of creating a duplicate.

Request body:
```json
{
  "content": "Bring the project files",
  "clientMessageId": "eb266a08-b3e5-4cdd-8383-d4c073590c06"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cba3a",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a2",
        "name": "Amar Sample",
        "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
        "statusMessage": "Available for a call after 5"
      },
      "messageType": "text",
      "content": "Bring the project files",
      "media": null,
      "call": null,
      "status": "delivered",
      "deliveredTo": [
        "6b18e7a38d12b4218d2cb9a9"
      ],
      "readBy": [],
      "clientMessageId": "eb266a08-b3e5-4cdd-8383-d4c073590c06",
      "createdAt": "2026-12-09T05:31:18.252Z",
      "updatedAt": "2026-12-09T05:31:18.266Z"
    },
    "duplicate": true
  }
}
```

### 64. Send an empty message (rejected)

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request body:
```json
{
  "content": ""
}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "A message needs text or a file"
}
```

### 65. Send an image with a caption

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request (multipart/form-data):
```json
{
  "file": "[file] profile.png (image/png, 70 bytes)",
  "content": "Our meeting spot"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cba4c",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a2",
        "name": "Amar Sample",
        "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
        "statusMessage": "Available for a call after 5"
      },
      "messageType": "image",
      "content": "Our meeting spot",
      "media": {
        "url": "/api/media/6b18e7a68d12b4218d2cba4c",
        "name": "profile.png",
        "size": 70,
        "mimeType": "image/png"
      },
      "call": null,
      "status": "sent",
      "deliveredTo": [],
      "readBy": [],
      "clientMessageId": null,
      "createdAt": "2026-12-09T05:31:18.293Z",
      "updatedAt": "2026-12-09T05:31:18.293Z"
    },
    "duplicate": false
  }
}
```

### 66. Send a PDF document (from Rohan)

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request (multipart/form-data):
```json
{
  "file": "[file] agenda.pdf (application/pdf, 42 bytes)"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cba59",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a9",
        "name": "Rohan Sample",
        "profileImage": "",
        "statusMessage": "Hey there! I am using ChitChat"
      },
      "messageType": "file",
      "content": "",
      "media": {
        "url": "/api/media/6b18e7a68d12b4218d2cba59",
        "name": "agenda.pdf",
        "size": 42,
        "mimeType": "application/pdf"
      },
      "call": null,
      "status": "sent",
      "deliveredTo": [],
      "readBy": [],
      "clientMessageId": null,
      "createdAt": "2026-12-09T05:31:18.319Z",
      "updatedAt": "2026-12-09T05:31:18.319Z"
    },
    "duplicate": false
  }
}
```

### 67. Send a voice message

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Record with `MediaRecorder`, send the blob as `file` and the length in whole seconds as `duration`. The server sets `messageType` to `audio` and strips `;codecs=opus` from the mime type.

Request (multipart/form-data):
```json
{
  "file": "[file] voice.webm (audio/webm;codecs=opus, 2048 bytes)",
  "duration": "7",
  "clientMessageId": "2c734d46-c7a7-4e9a-ad33-4f2892e9e942"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cba67",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a2",
        "name": "Amar Sample",
        "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
        "statusMessage": "Available for a call after 5"
      },
      "messageType": "audio",
      "content": "",
      "media": {
        "url": "/api/media/6b18e7a68d12b4218d2cba67",
        "name": "voice.webm",
        "size": 2048,
        "mimeType": "audio/webm",
        "duration": 7
      },
      "call": null,
      "status": "sent",
      "deliveredTo": [],
      "readBy": [],
      "clientMessageId": "2c734d46-c7a7-4e9a-ad33-4f2892e9e942",
      "createdAt": "2026-12-09T05:31:18.342Z",
      "updatedAt": "2026-12-09T05:31:18.342Z"
    },
    "duplicate": false
  }
}
```

### 68. Send a video message with a caption

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request (multipart/form-data):
```json
{
  "file": "[file] clip.mp4 (video/mp4, 4096 bytes)",
  "duration": "12",
  "content": "Look at this"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cba74",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a9",
        "name": "Rohan Sample",
        "profileImage": "",
        "statusMessage": "Hey there! I am using ChitChat"
      },
      "messageType": "video",
      "content": "Look at this",
      "media": {
        "url": "/api/media/6b18e7a68d12b4218d2cba74",
        "name": "clip.mp4",
        "size": 4096,
        "mimeType": "video/mp4",
        "duration": 12
      },
      "call": null,
      "status": "sent",
      "deliveredTo": [],
      "readBy": [],
      "clientMessageId": null,
      "createdAt": "2026-12-09T05:31:18.362Z",
      "updatedAt": "2026-12-09T05:31:18.362Z"
    },
    "duplicate": false
  }
}
```

### 69. Send a voice message above 10 MB (rejected)

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request (multipart/form-data):
```json
{
  "file": "[file] long.mp3 (audio/mpeg, 11534336 bytes)"
}
```

Response: **HTTP 413**

```json
{
  "success": false,
  "message": "Voice messages must be 10 MB or smaller"
}
```

### 70. Send a GIF (JSON)

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

A GIF message only stores a link. `media.url` is already absolute, so do not add the server origin or a token.

Request body:
```json
{
  "messageType": "gif",
  "gifUrl": "https://media1.giphy.com/media/abc123/giphy.gif",
  "gifPreviewUrl": "https://media1.giphy.com/media/abc123/200_s.gif",
  "gifTitle": "waving"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cba83",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a2",
        "name": "Amar Sample",
        "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
        "statusMessage": "Available for a call after 5"
      },
      "messageType": "gif",
      "content": "",
      "media": {
        "url": "https://media1.giphy.com/media/abc123/giphy.gif",
        "name": "waving",
        "size": 0,
        "mimeType": "image/gif",
        "previewUrl": "https://media1.giphy.com/media/abc123/200_s.gif"
      },
      "call": null,
      "status": "sent",
      "deliveredTo": [],
      "readBy": [],
      "clientMessageId": null,
      "createdAt": "2026-12-09T05:31:18.469Z",
      "updatedAt": "2026-12-09T05:31:18.469Z"
    },
    "duplicate": false
  }
}
```

### 71. Send a GIF from an unknown host (rejected)

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request body:
```json
{
  "messageType": "gif",
  "gifUrl": "https://evil.example.com/x.gif"
}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "GIFs can only come from Giphy or Tenor"
}
```

### 72. Send an executable (rejected)

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request (multipart/form-data):
```json
{
  "file": "[file] setup.exe (application/x-msdownload, 2 bytes)"
}
```

Response: **HTTP 415**

```json
{
  "success": false,
  "message": "Unsupported file type"
}
```

### 73. Send an image above 5 MB (rejected)

`POST /conversations/6b18e7a68d12b4218d2cb9fd/messages` · Bearer token

Request (multipart/form-data):
```json
{
  "file": "[file] camera.png (image/png, 6291456 bytes)"
}
```

Response: **HTTP 413**

```json
{
  "success": false,
  "message": "Images must be 5 MB or smaller"
}
```

### 74. Load the latest messages

`GET /conversations/6b18e7a68d12b4218d2cb9fd/messages?limit=5` · Bearer token

Messages are returned oldest first. Use `nextCursor` to load older messages. (Only the last 3 of the 5 returned messages are shown here to keep this file short.)

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "messages": [
      {
        "id": "6b18e7a68d12b4218d2cbad1",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "sender": {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5"
        },
        "messageType": "text",
        "content": "Batch message 6",
        "media": null,
        "call": null,
        "status": "delivered",
        "deliveredTo": [
          "6b18e7a38d12b4218d2cb9a9"
        ],
        "readBy": [],
        "clientMessageId": null,
        "createdAt": "2026-12-09T05:31:18.649Z",
        "updatedAt": "2026-12-09T05:31:18.662Z"
      },
      {
        "id": "6b18e7a68d12b4218d2cbadd",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "sender": {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5"
        },
        "messageType": "text",
        "content": "Batch message 7",
        "media": null,
        "call": null,
        "status": "delivered",
        "deliveredTo": [
          "6b18e7a38d12b4218d2cb9a9"
        ],
        "readBy": [],
        "clientMessageId": null,
        "createdAt": "2026-12-09T05:31:18.677Z",
        "updatedAt": "2026-12-09T05:31:18.693Z"
      },
      {
        "id": "6b18e7a68d12b4218d2cbae9",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "sender": {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5"
        },
        "messageType": "text",
        "content": "Batch message 8",
        "media": null,
        "call": null,
        "status": "delivered",
        "deliveredTo": [
          "6b18e7a38d12b4218d2cb9a9"
        ],
        "readBy": [],
        "clientMessageId": null,
        "createdAt": "2026-12-09T05:31:18.700Z",
        "updatedAt": "2026-12-09T05:31:18.714Z"
      }
    ],
    "hasMore": true,
    "nextCursor": "6b18e7a68d12b4218d2cbab9"
  }
}
```

### 75. Load older messages using the cursor

`GET /conversations/6b18e7a68d12b4218d2cb9fd/messages?limit=5&before=6b18e7a68d12b4218d2cbab9` · Bearer token

(Only the first 2 messages of the page are shown.)

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "messages": [
      {
        "id": "6b18e7a68d12b4218d2cba74",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "sender": {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat"
        },
        "messageType": "video",
        "content": "Look at this",
        "media": {
          "url": "/api/media/6b18e7a68d12b4218d2cba74",
          "name": "clip.mp4",
          "size": 4096,
          "mimeType": "video/mp4",
          "duration": 12
        },
        "call": null,
        "status": "delivered",
        "deliveredTo": [
          "6b18e7a38d12b4218d2cb9a2"
        ],
        "readBy": [],
        "clientMessageId": null,
        "createdAt": "2026-12-09T05:31:18.362Z",
        "updatedAt": "2026-12-09T05:31:18.376Z"
      },
      {
        "id": "6b18e7a68d12b4218d2cba83",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "sender": {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5"
        },
        "messageType": "gif",
        "content": "",
        "media": {
          "url": "https://media1.giphy.com/media/abc123/giphy.gif",
          "name": "waving",
          "size": 0,
          "mimeType": "image/gif",
          "previewUrl": "https://media1.giphy.com/media/abc123/200_s.gif"
        },
        "call": null,
        "status": "delivered",
        "deliveredTo": [
          "6b18e7a38d12b4218d2cb9a9"
        ],
        "readBy": [],
        "clientMessageId": null,
        "createdAt": "2026-12-09T05:31:18.469Z",
        "updatedAt": "2026-12-09T05:31:18.481Z"
      }
    ],
    "hasMore": true,
    "nextCursor": "6b18e7a68d12b4218d2cba74"
  }
}
```

### 76. Get one message

`GET /messages/6b18e7a68d12b4218d2cba19` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cba19",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a2",
        "name": "Amar Sample",
        "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
        "statusMessage": "Available for a call after 5"
      },
      "messageType": "text",
      "content": "Are we still on for 6 PM?",
      "media": null,
      "call": null,
      "status": "read",
      "deliveredTo": [
        "6b18e7a38d12b4218d2cb9a9"
      ],
      "readBy": [
        "6b18e7a38d12b4218d2cb9a9"
      ],
      "clientMessageId": "640df2f6-05af-45a9-8ce4-3243e8e1c4eb",
      "createdAt": "2026-12-09T05:31:18.177Z",
      "updatedAt": "2026-12-09T05:31:18.236Z"
    }
  }
}
```

### 77. Search GIFs (not configured on this server)

`GET /gifs/search?q=happy&limit=2` · Bearer token

This recording was made without a `GIPHY_API_KEY`, so the server answers 503. Hide the GIF button in that case. With a key the response looks like the **Format example** below (not recorded).

Response: **HTTP 503**

```json
{
  "success": false,
  "message": "GIF search is not configured on the server"
}
```

Format example (with a Giphy key), `GET /gifs/search?q=happy&limit=1` → **HTTP 200**:

```json
{
  "success": true,
  "data": {
    "gifs": [
      {
        "id": "xT9IgG50Fb7Mi0prBC",
        "title": "Happy Dance GIF",
        "url": "https://media1.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
        "previewUrl": "https://media1.giphy.com/media/xT9IgG50Fb7Mi0prBC/200_s.gif",
        "width": 320,
        "height": 240
      }
    ],
    "pagination": { "offset": 0, "count": 1, "total": 2847 }
  }
}
```

### 78. Trending GIFs path

`GET /gifs/trending?limit=24` · Bearer token

Same shape as search. Query: `limit` 1 to 50, `offset`.

Response: **HTTP 503**

```json
{
  "success": false,
  "message": "GIF search is not configured on the server"
}
```

## Notifications

One unread notification per user per conversation, updated with each new message.

### 79. List unread notifications

`GET /notifications?unreadOnly=true` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "notifications": [
      {
        "id": "6b18e7a6400f037a30271a17",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "messageId": "6b18e7a68d12b4218d2cbae9",
        "type": "message",
        "content": "Amar Sample: Batch message 8",
        "isRead": false,
        "createdAt": "2026-12-09T05:31:18.264Z"
      }
    ],
    "unreadCount": 1
  }
}
```

### 80. Mark one notification as read

`PUT /notifications/6b18e7a6400f037a30271a17/read` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "notification": {
      "id": "6b18e7a6400f037a30271a17",
      "conversationId": "6b18e7a68d12b4218d2cb9fd",
      "messageId": "6b18e7a68d12b4218d2cbae9",
      "type": "message",
      "content": "Amar Sample: Batch message 8",
      "isRead": true,
      "createdAt": "2026-12-09T05:31:18.264Z"
    }
  }
}
```

## Read receipts

### 81. Mark the whole conversation as read (REST)

`PUT /conversations/6b18e7a68d12b4218d2cb9fd/read` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "readCount": 13,
    "messageIds": [
      "6b18e7a68d12b4218d2cba3a",
      "6b18e7a68d12b4218d2cba4c",
      "6b18e7a68d12b4218d2cba67",
      "6b18e7a68d12b4218d2cba83",
      "6b18e7a68d12b4218d2cba95",
      "6b18e7a68d12b4218d2cbaa1",
      "6b18e7a68d12b4218d2cbaad",
      "6b18e7a68d12b4218d2cbab9",
      "6b18e7a68d12b4218d2cbac5",
      "6b18e7a68d12b4218d2cbad1",
      "6b18e7a68d12b4218d2cbadd",
      "6b18e7a68d12b4218d2cbae9",
      "6b18e7a68d12b4218d2cbb0c"
    ]
  }
}
```

### 82. Mark up to one message as read (REST)

`PUT /messages/6b18e7a68d12b4218d2cbb20/read` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "readCount": 1,
    "messageIds": [
      "6b18e7a68d12b4218d2cbb20"
    ]
  }
}
```

## Media

Attachments are never public. Each download checks that the caller is in the conversation. With Cloudinary configured the server answers **HTTP 302** with a `location` header pointing at a signed Cloudinary URL; browsers follow it automatically in `<img>`, `<audio>`, `<video>` and links. These recordings were made in local-disk mode, so the file is streamed directly.

### 83. Download an image as a participant (header token)

`GET /api/media/6b18e7a68d12b4218d2cba4c` · Bearer token

Response: **HTTP 200**

```json
{
  "content-type": "image/png",
  "content-disposition": "inline; filename*=UTF-8''profile.png",
  "accept-ranges": "bytes",
  "content-length": "70"
}
```

### 84. Display an image in an `<img>` tag (token in query string)

`GET /api/media/6b18e7a68d12b4218d2cba4c?token=<JWT>` · token in query string

Response: **HTTP 200**

```json
{
  "content-type": "image/png",
  "content-disposition": "inline; filename*=UTF-8''profile.png",
  "accept-ranges": "bytes",
  "content-length": "70"
}
```

### 85. Play a voice message

`GET /api/media/6b18e7a68d12b4218d2cba67?token=<JWT>` · token in query string

Audio and video play inline.

Response: **HTTP 200**

```json
{
  "content-type": "audio/webm",
  "content-disposition": "inline; filename*=UTF-8''voice.webm",
  "accept-ranges": "bytes",
  "content-length": "2048"
}
```

### 86. Seek inside a voice message (Range request)

`GET /api/media/6b18e7a68d12b4218d2cba67?token=<JWT>` · token in query string

Players send `Range` automatically when the user drags the progress bar.

Response: **HTTP 206**

```json
{
  "content-type": "audio/webm",
  "content-disposition": "inline; filename*=UTF-8''voice.webm",
  "content-range": "bytes 0-99/2048",
  "accept-ranges": "bytes",
  "content-length": "100"
}
```

### 87. Download as someone outside the conversation

`GET /api/media/6b18e7a68d12b4218d2cba4c?token=<JWT>` · token in query string

Response: **HTTP 404**

```json
{
  "content-type": "application/json; charset=utf-8",
  "content-length": "45"
}
```

## Groups

Group chat supports everything private chat does (text, photos, documents, voice, video, GIFs). Calls are one-to-one only.

### 88. Create a group

`POST /groups` · Bearer token

Request body:
```json
{
  "name": "Team",
  "description": "Project chat",
  "participantIds": [
    "6b18e7a38d12b4218d2cb9a9",
    "6b18e7a38d12b4218d2cb9ad"
  ]
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Group created",
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cbb45",
      "type": "group",
      "name": "Team",
      "description": "Project chat",
      "image": "",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9ad",
          "name": "Priya Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        }
      ],
      "otherUser": null,
      "admins": [
        "6b18e7a38d12b4218d2cb9a2"
      ],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": null,
      "lastMessageAt": null,
      "unreadCount": 0,
      "createdAt": "2026-12-09T05:31:18.943Z",
      "updatedAt": "2026-12-09T05:31:18.943Z"
    }
  }
}
```

### 89. Create a group with only yourself (rejected)

`POST /groups` · Bearer token

Request body:
```json
{
  "name": "Solo",
  "participantIds": [
    "6b18e7a38d12b4218d2cb9a2"
  ]
}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "Add at least one other participant"
}
```

### 90. Send a group message

`POST /conversations/6b18e7a68d12b4218d2cbb45/messages` · Bearer token

Request body:
```json
{
  "content": "Hello team"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cbb4c",
      "conversationId": "6b18e7a68d12b4218d2cbb45",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9a9",
        "name": "Rohan Sample",
        "profileImage": "",
        "statusMessage": "Hey there! I am using ChitChat"
      },
      "messageType": "text",
      "content": "Hello team",
      "media": null,
      "call": null,
      "status": "sent",
      "deliveredTo": [],
      "readBy": [],
      "clientMessageId": null,
      "createdAt": "2026-12-09T05:31:18.958Z",
      "updatedAt": "2026-12-09T05:31:18.958Z"
    },
    "duplicate": false
  }
}
```

### 91. Send a voice message in a group

`POST /conversations/6b18e7a68d12b4218d2cbb45/messages` · Bearer token

Request (multipart/form-data):
```json
{
  "file": "[file] voice.ogg (audio/ogg, 900 bytes)",
  "duration": "3"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "data": {
    "message": {
      "id": "6b18e7a68d12b4218d2cbb58",
      "conversationId": "6b18e7a68d12b4218d2cbb45",
      "sender": {
        "id": "6b18e7a38d12b4218d2cb9ad",
        "name": "Priya Sample",
        "profileImage": "",
        "statusMessage": "Hey there! I am using ChitChat"
      },
      "messageType": "audio",
      "content": "",
      "media": {
        "url": "/api/media/6b18e7a68d12b4218d2cbb58",
        "name": "voice.ogg",
        "size": 900,
        "mimeType": "audio/ogg",
        "duration": 3
      },
      "call": null,
      "status": "sent",
      "deliveredTo": [],
      "readBy": [],
      "clientMessageId": null,
      "createdAt": "2026-12-09T05:31:18.981Z",
      "updatedAt": "2026-12-09T05:31:18.981Z"
    },
    "duplicate": false
  }
}
```

### 92. Non-admin adds a member (rejected)

`POST /groups/6b18e7a68d12b4218d2cbb45/members` · Bearer token

Request body:
```json
{
  "userIds": [
    "6b18e7a48d12b4218d2cb9b1"
  ]
}
```

Response: **HTTP 403**

```json
{
  "success": false,
  "message": "Only group admins can perform this action"
}
```

### 93. Admin adds a member

`POST /groups/6b18e7a68d12b4218d2cbb45/members` · Bearer token

Request body:
```json
{
  "userIds": [
    "6b18e7a48d12b4218d2cb9b1"
  ]
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Members added",
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cbb45",
      "type": "group",
      "name": "Team",
      "description": "Project chat",
      "image": "",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9ad",
          "name": "Priya Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a48d12b4218d2cb9b1",
          "name": "Kiran Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      ],
      "otherUser": null,
      "admins": [
        "6b18e7a38d12b4218d2cb9a2"
      ],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": {
        "id": "6b18e7a68d12b4218d2cbb58",
        "content": "",
        "messageType": "audio",
        "senderId": "6b18e7a38d12b4218d2cb9ad",
        "status": "delivered",
        "createdAt": "2026-12-09T05:31:18.981Z"
      },
      "lastMessageAt": "2026-12-09T05:31:18.983Z",
      "unreadCount": 2,
      "createdAt": "2026-12-09T05:31:18.943Z",
      "updatedAt": "2026-12-09T05:31:19.014Z"
    },
    "added": [
      "6b18e7a48d12b4218d2cb9b1"
    ]
  }
}
```

### 94. Admin renames the group and sets a description

`PUT /groups/6b18e7a68d12b4218d2cbb45` · Bearer token

Request body:
```json
{
  "name": "Team Renamed",
  "description": "Updated description"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Group updated",
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cbb45",
      "type": "group",
      "name": "Team Renamed",
      "description": "Updated description",
      "image": "",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9ad",
          "name": "Priya Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a48d12b4218d2cb9b1",
          "name": "Kiran Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      ],
      "otherUser": null,
      "admins": [
        "6b18e7a38d12b4218d2cb9a2"
      ],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": {
        "id": "6b18e7a68d12b4218d2cbb58",
        "content": "",
        "messageType": "audio",
        "senderId": "6b18e7a38d12b4218d2cb9ad",
        "status": "delivered",
        "createdAt": "2026-12-09T05:31:18.981Z"
      },
      "lastMessageAt": "2026-12-09T05:31:18.983Z",
      "unreadCount": 2,
      "createdAt": "2026-12-09T05:31:18.943Z",
      "updatedAt": "2026-12-09T05:31:19.034Z"
    }
  }
}
```

### 95. Admin changes the group picture

`PUT /groups/6b18e7a68d12b4218d2cbb45` · Bearer token

Request (multipart/form-data):
```json
{
  "image": "[file] group.png (image/png, 70 bytes)"
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Group updated",
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cbb45",
      "type": "group",
      "name": "Team Renamed",
      "description": "Updated description",
      "image": "/uploads/images/186129993c7203d359fe5b2a7cc98d56.png",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9ad",
          "name": "Priya Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a48d12b4218d2cb9b1",
          "name": "Kiran Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      ],
      "otherUser": null,
      "admins": [
        "6b18e7a38d12b4218d2cb9a2"
      ],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": {
        "id": "6b18e7a68d12b4218d2cbb58",
        "content": "",
        "messageType": "audio",
        "senderId": "6b18e7a38d12b4218d2cb9ad",
        "status": "delivered",
        "createdAt": "2026-12-09T05:31:18.981Z"
      },
      "lastMessageAt": "2026-12-09T05:31:18.983Z",
      "unreadCount": 2,
      "createdAt": "2026-12-09T05:31:18.943Z",
      "updatedAt": "2026-12-09T05:31:19.051Z"
    }
  }
}
```

### 96. Member renames the group (rejected)

`PUT /groups/6b18e7a68d12b4218d2cbb45` · Bearer token

Request body:
```json
{
  "name": "Hack"
}
```

Response: **HTTP 403**

```json
{
  "success": false,
  "message": "Only group admins can perform this action"
}
```

### 97. Promote a member to admin

`PUT /groups/6b18e7a68d12b4218d2cbb45/admins/6b18e7a38d12b4218d2cb9a9` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Admin assigned",
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cbb45",
      "type": "group",
      "name": "Team Renamed",
      "description": "Updated description",
      "image": "/uploads/images/186129993c7203d359fe5b2a7cc98d56.png",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9ad",
          "name": "Priya Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a48d12b4218d2cb9b1",
          "name": "Kiran Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      ],
      "otherUser": null,
      "admins": [
        "6b18e7a38d12b4218d2cb9a2",
        "6b18e7a38d12b4218d2cb9a9"
      ],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": {
        "id": "6b18e7a68d12b4218d2cbb58",
        "content": "",
        "messageType": "audio",
        "senderId": "6b18e7a38d12b4218d2cb9ad",
        "status": "delivered",
        "createdAt": "2026-12-09T05:31:18.981Z"
      },
      "lastMessageAt": "2026-12-09T05:31:18.983Z",
      "unreadCount": 2,
      "createdAt": "2026-12-09T05:31:18.943Z",
      "updatedAt": "2026-12-09T05:31:19.072Z"
    }
  }
}
```

### 98. Demote an admin

`DELETE /groups/6b18e7a68d12b4218d2cbb45/admins/6b18e7a38d12b4218d2cb9a9` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Admin removed",
  "data": {
    "conversation": {
      "id": "6b18e7a68d12b4218d2cbb45",
      "type": "group",
      "name": "Team Renamed",
      "description": "Updated description",
      "image": "/uploads/images/186129993c7203d359fe5b2a7cc98d56.png",
      "participants": [
        {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a38d12b4218d2cb9ad",
          "name": "Priya Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": true,
          "lastSeen": null
        },
        {
          "id": "6b18e7a48d12b4218d2cb9b1",
          "name": "Kiran Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat",
          "online": false,
          "lastSeen": null
        }
      ],
      "otherUser": null,
      "admins": [
        "6b18e7a38d12b4218d2cb9a2"
      ],
      "createdBy": "6b18e7a38d12b4218d2cb9a2",
      "lastMessage": {
        "id": "6b18e7a68d12b4218d2cbb58",
        "content": "",
        "messageType": "audio",
        "senderId": "6b18e7a38d12b4218d2cb9ad",
        "status": "delivered",
        "createdAt": "2026-12-09T05:31:18.981Z"
      },
      "lastMessageAt": "2026-12-09T05:31:18.983Z",
      "unreadCount": 2,
      "createdAt": "2026-12-09T05:31:18.943Z",
      "updatedAt": "2026-12-09T05:31:19.091Z"
    }
  }
}
```

### 99. Remove the last admin (rejected)

`DELETE /groups/6b18e7a68d12b4218d2cbb45/admins/6b18e7a38d12b4218d2cb9a2` · Bearer token

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "A group must keep at least one admin"
}
```

### 100. Member removes another member (rejected)

`DELETE /groups/6b18e7a68d12b4218d2cbb45/members/6b18e7a48d12b4218d2cb9b1` · Bearer token

Response: **HTTP 403**

```json
{
  "success": false,
  "message": "Only group admins can remove other members"
}
```

### 101. Admin removes a member

`DELETE /groups/6b18e7a68d12b4218d2cbb45/members/6b18e7a48d12b4218d2cb9b1` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Member removed"
}
```

### 102. Leave a group

`DELETE /groups/6b18e7a68d12b4218d2cbb45/members/6b18e7a38d12b4218d2cb9ad` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "You left the group"
}
```

### 103. Open a group you left (404)

`GET /conversations/6b18e7a68d12b4218d2cbb45` · Bearer token

Response: **HTTP 404**

```json
{
  "success": false,
  "message": "Conversation not found"
}
```

### 104. Group changed (realtime)

Client `alice` receives `group_updated`

Re-fetch the conversation or update local state. `action` is one of `created`, `updated`, `members_added`, `member_left`, `member_removed`, `admin_added`, `admin_removed`.

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cbb45",
  "action": "created"
}
```

### 105. You were removed from a group (realtime)

Client `carol` receives `removed_from_group`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cbb45"
}
```

## Status updates (24-hour stories)

Visible to the owner's connections: contacts, people who have the owner as a contact, and people they have a private chat with. Each status disappears after 24 hours.

### 106. Post a text status

`POST /statuses` · Bearer token

Request body:
```json
{
  "type": "text",
  "content": "Out of office until Monday",
  "backgroundColor": "#6A1B9A"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Status posted",
  "data": {
    "status": {
      "id": "6b18e7a78d12b4218d2cbb94",
      "userId": "6b18e7a38d12b4218d2cb9a2",
      "type": "text",
      "content": "Out of office until Monday",
      "backgroundColor": "#6A1B9A",
      "media": null,
      "viewed": null,
      "viewCount": 0,
      "createdAt": "2026-12-09T05:31:19.136Z",
      "expiresAt": "2026-12-10T05:31:19.135Z"
    }
  }
}
```

### 107. A contact posted a status (realtime)

Client `bob` receives `status_posted`

Payload:
```json
{
  "userId": "6b18e7a38d12b4218d2cb9a2",
  "statusId": "6b18e7a78d12b4218d2cbb94",
  "type": "text",
  "createdAt": "2026-12-09T05:31:19.136Z"
}
```

### 108. Post a photo status with a caption

`POST /statuses` · Bearer token

Photos up to 5 MB, videos up to 50 MB (also send `duration` in seconds for videos). `hiddenFrom` (comma-separated user ids) hides it from specific people.

Request (multipart/form-data):
```json
{
  "file": "[file] sunset.png (image/png, 70 bytes)",
  "content": "Sunset"
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Status posted",
  "data": {
    "status": {
      "id": "6b18e7a78d12b4218d2cbb9b",
      "userId": "6b18e7a38d12b4218d2cb9a2",
      "type": "image",
      "content": "Sunset",
      "backgroundColor": null,
      "media": {
        "url": "/api/statuses/6b18e7a78d12b4218d2cbb9b/media",
        "name": "sunset.png",
        "size": 70,
        "mimeType": "image/png"
      },
      "viewed": null,
      "viewCount": 0,
      "createdAt": "2026-12-09T05:31:19.161Z",
      "expiresAt": "2026-12-10T05:31:19.160Z"
    }
  }
}
```

### 109. Post a text status with no text (rejected)

`POST /statuses` · Bearer token

Request body:
```json
{
  "type": "text",
  "content": ""
}
```

Response: **HTTP 400**

```json
{
  "success": false,
  "message": "A text status needs some text"
}
```

### 110. Post an unsupported file as status (rejected)

`POST /statuses` · Bearer token

Request (multipart/form-data):
```json
{
  "file": "[file] x.exe (application/x-msdownload, 2 bytes)"
}
```

Response: **HTTP 415**

```json
{
  "success": false,
  "message": "Unsupported file type"
}
```

### 111. Status feed (what Rohan sees)

`GET /statuses` · Bearer token

One entry per person with active statuses. People with unseen updates come first.

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "feed": [
      {
        "user": {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5",
          "online": true,
          "lastSeen": null
        },
        "statuses": [
          {
            "id": "6b18e7a78d12b4218d2cbb94",
            "userId": "6b18e7a38d12b4218d2cb9a2",
            "type": "text",
            "content": "Out of office until Monday",
            "backgroundColor": "#6A1B9A",
            "media": null,
            "viewed": false,
            "viewCount": null,
            "createdAt": "2026-12-09T05:31:19.136Z",
            "expiresAt": "2026-12-10T05:31:19.135Z"
          },
          {
            "id": "6b18e7a78d12b4218d2cbb9b",
            "userId": "6b18e7a38d12b4218d2cb9a2",
            "type": "image",
            "content": "Sunset",
            "backgroundColor": null,
            "media": {
              "url": "/api/statuses/6b18e7a78d12b4218d2cbb9b/media",
              "name": "sunset.png",
              "size": 70,
              "mimeType": "image/png"
            },
            "viewed": false,
            "viewCount": null,
            "createdAt": "2026-12-09T05:31:19.161Z",
            "expiresAt": "2026-12-10T05:31:19.160Z"
          }
        ],
        "hasUnviewed": true,
        "latestAt": "2026-12-09T05:31:19.161Z"
      }
    ]
  }
}
```

### 112. Status feed of someone not connected (empty)

`GET /statuses` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "feed": []
  }
}
```

### 113. Mark a status as viewed

`POST /statuses/6b18e7a78d12b4218d2cbb94/view` · Bearer token

Call this once when the status is first shown. Repeating it does not double count.

Response: **HTTP 200**

```json
{
  "success": true
}
```

### 114. Owner is told someone viewed the status (realtime)

Client `alice` receives `status_viewed`

Payload:
```json
{
  "statusId": "6b18e7a78d12b4218d2cbb94",
  "viewer": {
    "id": "6b18e7a38d12b4218d2cb9a9",
    "name": "Rohan Sample",
    "profileImage": "",
    "statusMessage": "Hey there! I am using ChitChat"
  },
  "viewedAt": "2026-12-09T05:31:19.199Z"
}
```

### 115. My statuses with view counts

`GET /statuses/mine` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "statuses": [
      {
        "id": "6b18e7a78d12b4218d2cbb94",
        "userId": "6b18e7a38d12b4218d2cb9a2",
        "type": "text",
        "content": "Out of office until Monday",
        "backgroundColor": "#6A1B9A",
        "media": null,
        "viewed": null,
        "viewCount": 1,
        "createdAt": "2026-12-09T05:31:19.136Z",
        "expiresAt": "2026-12-10T05:31:19.135Z"
      },
      {
        "id": "6b18e7a78d12b4218d2cbb9b",
        "userId": "6b18e7a38d12b4218d2cb9a2",
        "type": "image",
        "content": "Sunset",
        "backgroundColor": null,
        "media": {
          "url": "/api/statuses/6b18e7a78d12b4218d2cbb9b/media",
          "name": "sunset.png",
          "size": 70,
          "mimeType": "image/png"
        },
        "viewed": null,
        "viewCount": 0,
        "createdAt": "2026-12-09T05:31:19.161Z",
        "expiresAt": "2026-12-10T05:31:19.160Z"
      }
    ]
  }
}
```

### 116. Who viewed my status

`GET /statuses/6b18e7a78d12b4218d2cbb94/viewers` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "viewers": [
      {
        "user": {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat"
        },
        "viewedAt": "2026-12-09T05:31:19.196Z"
      }
    ]
  }
}
```

### 117. Viewer list as a non-owner (rejected)

`GET /statuses/6b18e7a78d12b4218d2cbb94/viewers` · Bearer token

Response: **HTTP 403**

```json
{
  "success": false,
  "message": "Only the owner can see who viewed a status"
}
```

### 118. Load a status photo (token in query string)

`GET /api/statuses/6b18e7a78d12b4218d2cbb9b/media?token=<JWT>` · token in query string

Response: **HTTP 200**

```json
{
  "content-type": "image/png",
  "content-disposition": "inline; filename*=UTF-8''sunset.png",
  "accept-ranges": "bytes",
  "content-length": "70"
}
```

### 119. Load a status photo as a stranger

`GET /api/statuses/6b18e7a78d12b4218d2cbb9b/media?token=<JWT>` · token in query string

Response: **HTTP 404**

```json
{
  "content-type": "application/json; charset=utf-8",
  "content-length": "46"
}
```

### 120. Post a status hidden from Rohan

`POST /statuses` · Bearer token

Request body:
```json
{
  "type": "text",
  "content": "Surprise party plans",
  "hiddenFrom": [
    "6b18e7a38d12b4218d2cb9a9"
  ]
}
```

Response: **HTTP 201**

```json
{
  "success": true,
  "message": "Status posted",
  "data": {
    "status": {
      "id": "6b18e7a78d12b4218d2cbbc7",
      "userId": "6b18e7a38d12b4218d2cb9a2",
      "type": "text",
      "content": "Surprise party plans",
      "backgroundColor": "#128C7E",
      "media": null,
      "viewed": null,
      "viewCount": 0,
      "createdAt": "2026-12-09T05:31:19.248Z",
      "expiresAt": "2026-12-10T05:31:19.247Z"
    }
  }
}
```

### 121. Open a status that is hidden from you

`POST /statuses/6b18e7a78d12b4218d2cbbc7/view` · Bearer token

Response: **HTTP 404**

```json
{
  "success": false,
  "message": "Status not found"
}
```

### 122. Delete my status

`DELETE /statuses/6b18e7a78d12b4218d2cbb9b` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Status deleted"
}
```

### 123. A status was deleted (realtime)

Client `bob` receives `status_deleted`

Payload:
```json
{
  "userId": "6b18e7a38d12b4218d2cb9a2",
  "statusId": "6b18e7a78d12b4218d2cbb9b"
}
```

### 124. Delete someone else's status (rejected)

`DELETE /statuses/6b18e7a78d12b4218d2cbb94` · Bearer token

Response: **HTTP 404**

```json
{
  "success": false,
  "message": "Status not found"
}
```

## Voice and video calls

One-to-one calls. The server rings the other person, relays WebRTC signalling and records history. Audio and video travel directly between the two browsers. Calls ring only while the callee has the app open.

### 125. Get ICE servers for WebRTC

`GET /calls/ice-servers` · Bearer token

Pass `iceServers` to `new RTCPeerConnection({ iceServers })`. When the backend has TURN configured it is included automatically.

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "iceServers": [
      {
        "urls": [
          "stun:stun.l.google.com:19302",
          "stun:stun1.l.google.com:19302"
        ]
      }
    ],
    "ttlSeconds": 3600,
    "hasTurn": false
  }
}
```

### 126. Start a video call (caller)

Client `alice` emits `call:invite`

Get the camera and microphone first (`getUserMedia`), then invite. `type` is `audio` or `video`.

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "type": "video"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "ringing",
    "endReason": "",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": null,
    "endedAt": null,
    "duration": 0
  }
}
```

### 127. The call rings on every device of the callee

Client `bob` receives `call:incoming`

Show the full-screen incoming-call overlay. Every open tab or device receives this.

Payload:
```json
{
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "ringing",
    "endReason": "",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": null,
    "endedAt": null,
    "duration": 0
  }
}
```

### 128. Start a second call while already calling (rejected)

Client `alice` emits `call:invite`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "type": "audio"
}
```

Acknowledgement:
```json
{
  "ok": false,
  "error": {
    "status": 409,
    "message": "You are already in a call"
  }
}
```

### 129. Call inside a group (rejected)

Client `carol` emits `call:invite`

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cbb45",
  "type": "audio"
}
```

Acknowledgement:
```json
{
  "ok": false,
  "error": {
    "status": 404,
    "message": "Conversation not found"
  }
}
```

### 130. Accept the call (callee)

Client `bob` emits `call:accept`

Create the `RTCPeerConnection` and attach the `call:signal` listener BEFORE emitting this.

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "active",
    "endReason": "",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": "2026-12-09T05:31:19.290Z",
    "endedAt": null,
    "duration": 0
  }
}
```

### 131. Caller is told the call was accepted

Client `alice` receives `call:accepted`

Now the caller creates the WebRTC offer and sends it with `call:signal`.

Payload:
```json
{
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "active",
    "endReason": "",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": "2026-12-09T05:31:19.290Z",
    "endedAt": null,
    "duration": 0
  }
}
```

### 132. Other devices stop ringing

Client `bob (second device)` receives `call:handled`

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "by": "accepted"
}
```

### 133. Send the WebRTC offer (caller)

Client `alice` emits `call:signal`

The SDP is shortened here. Send the real `offer.sdp`.

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "data": {
    "type": "offer",
    "sdp": "v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\n..."
  }
}
```

Acknowledgement:
```json
{
  "ok": true
}
```

### 134. Callee receives the offer

Client `bob` receives `call:signal`

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "from": "6b18e7a38d12b4218d2cb9a2",
  "data": {
    "type": "offer",
    "sdp": "v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\n..."
  }
}
```

### 135. Send the WebRTC answer (callee)

Client `bob` emits `call:signal`

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "data": {
    "type": "answer",
    "sdp": "v=0\r\no=- 8240173498231230032 2 IN IP4 127.0.0.1\r\n..."
  }
}
```

Acknowledgement:
```json
{
  "ok": true
}
```

### 136. Send an ICE candidate

Client `bob` emits `call:signal`

Send `event.candidate.toJSON()` for every `icecandidate` event. Buffer incoming candidates until `setRemoteDescription` has finished.

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "data": {
    "type": "candidate",
    "candidate": {
      "candidate": "candidate:842163049 1 udp 1677729535 203.0.113.7 56143 typ srflx",
      "sdpMid": "0",
      "sdpMLineIndex": 0
    }
  }
}
```

Acknowledgement:
```json
{
  "ok": true
}
```

### 137. Tell the other side you muted

Client `alice` emits `call:media_state`

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "audio": false,
  "video": true
}
```

Acknowledgement:
```json
{
  "ok": true
}
```

### 138. Other side sees the mute icon

Client `bob` receives `call:media_state`

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "userId": "6b18e7a38d12b4218d2cb9a2",
  "audio": false,
  "video": true
}
```

### 139. Hang up

Client `bob` emits `call:end`

Payload:
```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "ended",
    "endReason": "hangup",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": "2026-12-09T05:31:19.290Z",
    "endedAt": "2026-12-09T05:31:20.801Z",
    "duration": 2
  }
}
```

### 140. Call ended (both sides)

Client `alice` receives `call:ended`

Always stop all tracks and close the peer connection when this arrives. `reason` is one of `hangup`, `rejected`, `caller_cancelled`, `no_answer`, `offline`, `busy`, `disconnected`, `caller_disconnected`, `callee_disconnected`, `server_restart`.

Payload:
```json
{
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "ended",
    "endReason": "hangup",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": "2026-12-09T05:31:19.290Z",
    "endedAt": "2026-12-09T05:31:20.801Z",
    "duration": 2
  },
  "reason": "hangup"
}
```

### 141. The call appears in the chat as a message

`GET /conversations/6b18e7a68d12b4218d2cb9fd/messages?limit=1` · Bearer token

`messageType` is `call` and `content` is ready to display. Render it as a centered system row.

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "messages": [
      {
        "id": "6b18e7a88d12b4218d2cbbeb",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "sender": {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5"
        },
        "messageType": "call",
        "content": "Video call (0:02)",
        "media": null,
        "call": {
          "callId": "6b18e7a78d12b4218d2cbbd8",
          "callType": "video",
          "status": "ended",
          "duration": 2
        },
        "status": "sent",
        "deliveredTo": [],
        "readBy": [],
        "clientMessageId": null,
        "createdAt": "2026-12-09T05:31:20.817Z",
        "updatedAt": "2026-12-09T05:31:20.817Z"
      }
    ],
    "hasMore": true,
    "nextCursor": "6b18e7a88d12b4218d2cbbeb"
  }
}
```

### 142. Decline a call (callee)

Client `bob` emits `call:reject`

Payload:
```json
{
  "callId": "6b18e7a98d12b4218d2cbbf9"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "call": {
    "id": "6b18e7a98d12b4218d2cbbf9",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "audio",
    "status": "rejected",
    "endReason": "rejected",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:21.147Z",
    "answeredAt": null,
    "endedAt": "2026-12-09T05:31:21.156Z",
    "duration": 0
  }
}
```

### 143. Caller is told the call was declined

Client `alice` receives `call:ended`

Payload:
```json
{
  "call": {
    "id": "6b18e7a98d12b4218d2cbbf9",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "audio",
    "status": "rejected",
    "endReason": "rejected",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:21.147Z",
    "answeredAt": null,
    "endedAt": "2026-12-09T05:31:21.156Z",
    "duration": 0
  },
  "reason": "rejected"
}
```

### 144. Cancel a call before it is answered (caller)

Client `alice` emits `call:end`

The callee gets a "Missed voice call" line in the chat and an `unread_updated` event.

Payload:
```json
{
  "callId": "6b18e7a98d12b4218d2cbc0e"
}
```

Acknowledgement:
```json
{
  "ok": true,
  "call": {
    "id": "6b18e7a98d12b4218d2cbc0e",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "audio",
    "status": "cancelled",
    "endReason": "caller_cancelled",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:21.178Z",
    "answeredAt": null,
    "endedAt": "2026-12-09T05:31:21.189Z",
    "duration": 0
  }
}
```

### 145. Call someone who is already in a call

Client `carol` emits `call:invite`

Show "Rohan is busy". A missed call is recorded for him.

Payload:
```json
{
  "conversationId": "6b18e7a98d12b4218d2cbc2d",
  "type": "audio"
}
```

Acknowledgement:
```json
{
  "ok": false,
  "error": {
    "status": 409,
    "message": "User is busy on another call",
    "code": "BUSY"
  }
}
```

### 146. Call someone who is offline

Client `alice` emits `call:invite`

Show "Rohan is offline". There is no push notification, so a missed call is recorded and he sees it in the chat later.

Payload:
```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "type": "audio"
}
```

Acknowledgement:
```json
{
  "ok": false,
  "error": {
    "status": 409,
    "message": "User is offline",
    "code": "OFFLINE"
  }
}
```

### 147. Call history

`GET /calls?limit=3` · Bearer token

`direction` and `missed` are from the point of view of the logged-in user. Page with `before=<nextCursor>`.

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "calls": [
      {
        "id": "6b18e7a98d12b4218d2cbc54",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "type": "audio",
        "status": "missed",
        "endReason": "offline",
        "caller": {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5"
        },
        "callee": {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat"
        },
        "startedAt": "2026-12-09T05:31:21.888Z",
        "answeredAt": null,
        "endedAt": "2026-12-09T05:31:21.890Z",
        "duration": 0,
        "direction": "incoming",
        "missed": true
      },
      {
        "id": "6b18e7a98d12b4218d2cbc32",
        "conversationId": "6b18e7a98d12b4218d2cbc2d",
        "type": "audio",
        "status": "missed",
        "endReason": "busy",
        "caller": {
          "id": "6b18e7a38d12b4218d2cb9ad",
          "name": "Priya Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat"
        },
        "callee": {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat"
        },
        "startedAt": "2026-12-09T05:31:21.235Z",
        "answeredAt": null,
        "endedAt": "2026-12-09T05:31:21.237Z",
        "duration": 0,
        "direction": "incoming",
        "missed": true
      },
      {
        "id": "6b18e7a98d12b4218d2cbc24",
        "conversationId": "6b18e7a68d12b4218d2cb9fd",
        "type": "audio",
        "status": "cancelled",
        "endReason": "caller_cancelled",
        "caller": {
          "id": "6b18e7a38d12b4218d2cb9a2",
          "name": "Amar Sample",
          "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
          "statusMessage": "Available for a call after 5"
        },
        "callee": {
          "id": "6b18e7a38d12b4218d2cb9a9",
          "name": "Rohan Sample",
          "profileImage": "",
          "statusMessage": "Hey there! I am using ChitChat"
        },
        "startedAt": "2026-12-09T05:31:21.213Z",
        "answeredAt": null,
        "endedAt": "2026-12-09T05:31:21.260Z",
        "duration": 0,
        "direction": "incoming",
        "missed": true
      }
    ],
    "hasMore": true,
    "nextCursor": "6b18e7a98d12b4218d2cbc24"
  }
}
```

## Admin (optional)

Requires `role: admin`. Amar is promoted directly in the database for this recording.

### 148. List users (admin)

`GET /admin/users?page=1&limit=3` · Bearer token

Response: **HTTP 200**

```json
{
  "success": true,
  "data": {
    "users": [
      {
        "id": "6b18e7a48d12b4218d2cb9b1",
        "name": "Kiran Sample",
        "email": "dave@example.com",
        "role": "user",
        "isActive": true,
        "online": false,
        "lastSeen": null,
        "createdAt": "2026-12-09T05:31:16.124Z"
      },
      {
        "id": "6b18e7a38d12b4218d2cb9ad",
        "name": "Priya Sample",
        "email": "carol@example.com",
        "role": "user",
        "isActive": true,
        "online": true,
        "lastSeen": null,
        "createdAt": "2026-12-09T05:31:15.764Z"
      },
      {
        "id": "6b18e7a38d12b4218d2cb9a9",
        "name": "Rohan Sample",
        "email": "bob@example.com",
        "role": "user",
        "isActive": true,
        "online": false,
        "lastSeen": "2026-12-09T05:31:21.285Z",
        "createdAt": "2026-12-09T05:31:15.405Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 3,
      "total": 4,
      "pages": 2
    }
  }
}
```

### 149. List users as a normal user (rejected)

`GET /admin/users` · Bearer token

Response: **HTTP 403**

```json
{
  "success": false,
  "message": "Admin access required"
}
```

### 150. Disable an account

`PUT /admin/users/6b18e7a48d12b4218d2cb9b1/status` · Bearer token

Request body:
```json
{
  "isActive": false
}
```

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Account disabled",
  "data": {
    "user": {
      "id": "6b18e7a48d12b4218d2cb9b1",
      "name": "Kiran Sample",
      "isActive": false
    }
  }
}
```

### 151. Disabled user tries to log in

`POST /auth/login` · no token

Request body:
```json
{
  "identifier": "dave@example.com",
  "password": "Password123"
}
```

Response: **HTTP 403**

```json
{
  "success": false,
  "message": "This account has been disabled"
}
```

### 152. Disabled user's old token stops working

`GET /auth/me` · Bearer token

Response: **HTTP 401**

```json
{
  "success": false,
  "message": "Invalid or expired token"
}
```

## Logout and disconnect

### 153. Log out

`POST /auth/logout` · Bearer token

Also disconnects the user's open sockets.

Response: **HTTP 200**

```json
{
  "success": true,
  "message": "Logged out"
}
```

### 154. Open sockets are closed on logout

Client `carol` receives `disconnect`:

```json
{
  "reason": "io server disconnect"
}
```

### 155. Token is rejected after logout

`GET /auth/me` · Bearer token

Response: **HTTP 401**

```json
{
  "success": false,
  "message": "Invalid or expired token"
}
```

## Socket.IO events summary

The first payload of every server-to-client event seen during this run.

### `call:accepted`

```json
{
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "active",
    "endReason": "",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": "2026-12-09T05:31:19.290Z",
    "endedAt": null,
    "duration": 0
  }
}
```

### `call:ended`

```json
{
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "ended",
    "endReason": "hangup",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": "2026-12-09T05:31:19.290Z",
    "endedAt": "2026-12-09T05:31:20.801Z",
    "duration": 2
  },
  "reason": "hangup"
}
```

### `call:handled`

```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "by": "accepted"
}
```

### `call:incoming`

```json
{
  "call": {
    "id": "6b18e7a78d12b4218d2cbbd8",
    "conversationId": "6b18e7a68d12b4218d2cb9fd",
    "type": "video",
    "status": "ringing",
    "endReason": "",
    "caller": {
      "id": "6b18e7a38d12b4218d2cb9a2",
      "name": "Amar Sample",
      "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
      "statusMessage": "Available for a call after 5"
    },
    "callee": {
      "id": "6b18e7a38d12b4218d2cb9a9",
      "name": "Rohan Sample",
      "profileImage": "",
      "statusMessage": "Hey there! I am using ChitChat"
    },
    "startedAt": "2026-12-09T05:31:19.278Z",
    "answeredAt": null,
    "endedAt": null,
    "duration": 0
  }
}
```

### `call:media_state`

```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "userId": "6b18e7a38d12b4218d2cb9a2",
  "audio": false,
  "video": true
}
```

### `call:signal`

```json
{
  "callId": "6b18e7a78d12b4218d2cbbd8",
  "from": "6b18e7a38d12b4218d2cb9a2",
  "data": {
    "type": "offer",
    "sdp": "v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\n..."
  }
}
```

### `conversation_read`

```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "unreadCount": 0
}
```

### `group_updated`

```json
{
  "conversationId": "6b18e7a68d12b4218d2cbb45",
  "action": "created"
}
```

### `message_delivered`

```json
{
  "messageId": "6b18e7a68d12b4218d2cba19",
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "deliveredTo": [
    "6b18e7a38d12b4218d2cb9a9"
  ],
  "status": "delivered"
}
```

### `message_read`

```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "readerId": "6b18e7a38d12b4218d2cb9a9",
  "messageIds": [
    "6b18e7a68d12b4218d2cba19",
    "6b18e7a68d12b4218d2cba25"
  ]
}
```

### `new_message`

```json
{
  "id": "6b18e7a68d12b4218d2cba19",
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "sender": {
    "id": "6b18e7a38d12b4218d2cb9a2",
    "name": "Amar Sample",
    "profileImage": "/uploads/images/c12ec7ea2fb42c069d5a85cfdfb9bf92.png",
    "statusMessage": "Available for a call after 5"
  },
  "messageType": "text",
  "content": "Are we still on for 6 PM?",
  "media": null,
  "call": null,
  "status": "sent",
  "deliveredTo": [],
  "readBy": [],
  "clientMessageId": "640df2f6-05af-45a9-8ce4-3243e8e1c4eb",
  "createdAt": "2026-12-09T05:31:18.177Z",
  "updatedAt": "2026-12-09T05:31:18.177Z"
}
```

### `notification`

```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "messageId": "6b18e7a68d12b4218d2cba19",
  "type": "message",
  "content": "Amar Sample: Are we still on for 6 PM?"
}
```

### `removed_from_group`

```json
{
  "conversationId": "6b18e7a68d12b4218d2cbb45"
}
```

### `status_deleted`

```json
{
  "userId": "6b18e7a38d12b4218d2cb9a2",
  "statusId": "6b18e7a78d12b4218d2cbb9b"
}
```

### `status_posted`

```json
{
  "userId": "6b18e7a38d12b4218d2cb9a2",
  "statusId": "6b18e7a78d12b4218d2cbb94",
  "type": "text",
  "createdAt": "2026-12-09T05:31:19.136Z"
}
```

### `status_viewed`

```json
{
  "statusId": "6b18e7a78d12b4218d2cbb94",
  "viewer": {
    "id": "6b18e7a38d12b4218d2cb9a9",
    "name": "Rohan Sample",
    "profileImage": "",
    "statusMessage": "Hey there! I am using ChitChat"
  },
  "viewedAt": "2026-12-09T05:31:19.199Z"
}
```

### `unread_updated`

```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "unreadCount": 1
}
```

### `user_offline`

```json
{
  "userId": "6b18e7a38d12b4218d2cb9a9",
  "lastSeen": "2026-12-09T05:31:21.285Z"
}
```

### `user_online`

```json
{
  "userId": "6b18e7a38d12b4218d2cb9a9"
}
```

### `user_typing`

```json
{
  "conversationId": "6b18e7a68d12b4218d2cb9fd",
  "userId": "6b18e7a38d12b4218d2cb9a2",
  "isTyping": true
}
```
