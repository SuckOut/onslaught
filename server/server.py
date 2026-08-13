#!/usr/bin/env python3
"""
Onslaught multiplayer relay server.
Host-authoritative: host runs simulation, clients send inputs, host broadcasts state.
Chat is relayed to all room members. Up to 4 players per room.
"""

from __future__ import annotations

import asyncio
import json
import random
import string
import time
from dataclasses import dataclass, field
from typing import Any, Dict, Optional, Set

try:
    from websockets.asyncio.server import serve
    from websockets.server import ServerConnection
except ImportError:
    from websockets.server import serve  # type: ignore
    from websockets import WebSocketServerProtocol as ServerConnection  # type: ignore

MAX_PLAYERS = 4
HOST = "0.0.0.0"
PORT = 9876


def code(n: int = 4) -> str:
    alphabet = string.ascii_uppercase + string.digits
    # avoid ambiguous chars
    alphabet = alphabet.replace("O", "").replace("0", "").replace("I", "").replace("1", "")
    return "".join(random.choice(alphabet) for _ in range(n))


@dataclass
class Player:
    id: str
    name: str
    ws: Any
    slot: int = -1
    is_host: bool = False


@dataclass
class Room:
    id: str
    players: Dict[str, Player] = field(default_factory=dict)
    host_id: Optional[str] = None
    started: bool = False
    created: float = field(default_factory=time.time)

    def public_players(self):
        return [
            {
                "id": p.id,
                "name": p.name,
                "slot": p.slot,
                "isHost": p.is_host,
            }
            for p in sorted(self.players.values(), key=lambda x: x.slot)
        ]


class Server:
    def __init__(self) -> None:
        self.rooms: Dict[str, Room] = {}
        self.client_room: Dict[str, str] = {}  # playerId -> roomId
        self._pid = 0

    def next_id(self) -> str:
        self._pid += 1
        return f"p{self._pid}"

    async def send(self, ws: Any, obj: dict) -> None:
        try:
            await ws.send(json.dumps(obj))
        except Exception:
            pass

    async def broadcast(self, room: Room, obj: dict, except_id: Optional[str] = None) -> None:
        data = json.dumps(obj)
        dead: Set[str] = set()
        for pid, p in room.players.items():
            if except_id and pid == except_id:
                continue
            try:
                await p.ws.send(data)
            except Exception:
                dead.add(pid)
        for pid in dead:
            await self.leave(pid)

    async def welcome(self, ws: Any, player_id: str) -> None:
        await self.send(ws, {"type": "welcome", "playerId": player_id})

    def find_free_slot(self, room: Room) -> int:
        used = {p.slot for p in room.players.values() if p.slot >= 0}
        for i in range(MAX_PLAYERS):
            if i not in used:
                return i
        return -1

    async def create_room(self, player_id: str, ws: Any, name: str) -> None:
        if player_id in self.client_room:
            await self.leave(player_id)

        rid = code(4)
        while rid in self.rooms:
            rid = code(4)

        room = Room(id=rid)
        player = Player(id=player_id, name=name[:16] or "Commander", ws=ws, slot=0, is_host=True)
        room.players[player_id] = player
        room.host_id = player_id
        self.rooms[rid] = room
        self.client_room[player_id] = rid

        await self.send(
            ws,
            {
                "type": "room",
                "roomId": rid,
                "slot": 0,
                "isHost": True,
                "players": room.public_players(),
            },
        )

    async def join_room(self, player_id: str, ws: Any, room_id: str, name: str) -> None:
        room_id = (room_id or "").upper().strip()
        room = self.rooms.get(room_id)
        if not room:
            await self.send(ws, {"type": "error", "message": "Room not found"})
            return
        if room.started:
            await self.send(ws, {"type": "error", "message": "Game already started"})
            return
        if len(room.players) >= MAX_PLAYERS:
            await self.send(ws, {"type": "error", "message": "Room is full (4 players)"})
            return

        if player_id in self.client_room:
            await self.leave(player_id)

        slot = self.find_free_slot(room)
        if slot < 0:
            await self.send(ws, {"type": "error", "message": "No free slots"})
            return

        player = Player(
            id=player_id,
            name=name[:16] or f"Player{slot + 1}",
            ws=ws,
            slot=slot,
            is_host=False,
        )
        room.players[player_id] = player
        self.client_room[player_id] = room_id

        await self.send(
            ws,
            {
                "type": "room",
                "roomId": room_id,
                "slot": slot,
                "isHost": False,
                "players": room.public_players(),
            },
        )
        await self.broadcast(
            room,
            {"type": "players", "players": room.public_players()},
        )

    async def start_game(self, player_id: str, msg: dict) -> None:
        room_id = self.client_room.get(player_id)
        if not room_id:
            return
        room = self.rooms.get(room_id)
        if not room or room.host_id != player_id:
            return
        room.started = True
        await self.broadcast(
            room,
            {
                "type": "start",
                "playerCount": len(room.players),
                "stageIndex": int(msg.get("stageIndex") or 0),
                "players": room.public_players(),
            },
        )

    async def relay_input(self, player_id: str, msg: dict) -> None:
        room_id = self.client_room.get(player_id)
        if not room_id:
            return
        room = self.rooms.get(room_id)
        if not room:
            return
        player = room.players.get(player_id)
        if not player:
            return
        # Send to host only (host simulates)
        if room.host_id and room.host_id in room.players:
            host = room.players[room.host_id]
            if player_id != room.host_id:
                await self.send(
                    host.ws,
                    {
                        "type": "input",
                        "playerId": player_id,
                        "slot": player.slot,
                        "input": msg.get("input") or {},
                    },
                )

    async def relay_state(self, player_id: str, msg: dict) -> None:
        room_id = self.client_room.get(player_id)
        if not room_id:
            return
        room = self.rooms.get(room_id)
        if not room or room.host_id != player_id:
            return
        # Broadcast state to non-host clients
        await self.broadcast(
            room,
            {"type": "state", "state": msg.get("state")},
            except_id=player_id,
        )

    async def leave(self, player_id: str) -> None:
        room_id = self.client_room.pop(player_id, None)
        if not room_id:
            return
        room = self.rooms.get(room_id)
        if not room:
            return
        room.players.pop(player_id, None)

        if not room.players:
            self.rooms.pop(room_id, None)
            return

        # reassign host if needed
        if room.host_id == player_id:
            new_host = next(iter(room.players.values()))
            room.host_id = new_host.id
            new_host.is_host = True
            for p in room.players.values():
                if p.id != new_host.id:
                    p.is_host = False

        await self.broadcast(
            room,
            {"type": "players", "players": room.public_players()},
        )
        # notify new host
        if room.host_id in room.players:
            host = room.players[room.host_id]
            await self.send(
                host.ws,
                {
                    "type": "room",
                    "roomId": room.id,
                    "slot": host.slot,
                    "isHost": True,
                    "players": room.public_players(),
                },
            )

    async def handler(self, ws: ServerConnection) -> None:
        player_id = self.next_id()
        await self.welcome(ws, player_id)
        try:
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                mtype = msg.get("type")
                if mtype == "create":
                    await self.create_room(player_id, ws, msg.get("name") or "Commander")
                elif mtype == "join":
                    await self.join_room(
                        player_id, ws, msg.get("roomId") or "", msg.get("name") or "Commander"
                    )
                elif mtype == "start":
                    await self.start_game(player_id, msg)
                elif mtype == "input":
                    await self.relay_input(player_id, msg)
                elif mtype == "state":
                    await self.relay_state(player_id, msg)
                elif mtype == "chat":
                    await self.relay_chat(player_id, msg)
                elif mtype == "leave":
                    await self.leave(player_id)
                elif mtype == "ping":
                    await self.send(ws, {"type": "pong", "t": msg.get("t")})
        finally:
            await self.leave(player_id)

    async def relay_chat(self, player_id: str, msg: dict) -> None:
        room_id = self.client_room.get(player_id)
        if not room_id:
            return
        room = self.rooms.get(room_id)
        if not room:
            return
        player = room.players.get(player_id)
        if not player:
            return
        text = str(msg.get("text") or "").strip()
        if not text:
            return
        # Cap length to keep chat clean
        text = text[:120]
        await self.broadcast(
            room,
            {
                "type": "chat",
                "playerId": player_id,
                "name": player.name,
                "slot": player.slot,
                "text": text,
                "t": time.time(),
            },
        )


async def main() -> None:
    server = Server()
    print(f"Onslaught multiplayer server on ws://{HOST}:{PORT}")
    print("Rooms: up to 4 players · host-authoritative relay · chat")
    async with serve(server.handler, HOST, PORT, max_size=2**22):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
