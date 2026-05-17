"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { motion } from "framer-motion";
import { ChevronRight, Plus } from "lucide-react";

export default function Home() {
  const router = useRouter();
  const [roomCode, setRoomCode] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleCreateRoom = async () => {
    if (!playerName.trim()) {
      setError("Please enter your name first!");
      return;
    }
    setLoading(true);
    setError("");

    // Generate a 6 character code
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    
    // 1. Create the room
    const { data: room, error: roomError } = await supabase
      .from('rooms')
      .insert([{ code, status: 'LOBBY', game_order: '["WAVELENGTH", "IMPOSTER_WORD", "IMPOSTER_QUESTION"]' }])
      .select()
      .single();

    if (roomError || !room) {
      console.error(roomError);
      setError("Failed to create room. Did you set up the DB?");
      setLoading(false);
      return;
    }

    // 2. Add player as host
    const { data: player, error: playerError } = await supabase
      .from('players')
      .insert([{ room_id: room.id, name: playerName, is_host: true }])
      .select()
      .single();

    if (playerError) {
      console.error(playerError);
      setError("Failed to join as host.");
      setLoading(false);
      return;
    }

    // 3. Store player id in localStorage to persist across refreshes
    localStorage.setItem('pulse_player_id', player.id);
    
    // 4. Redirect to room
    router.push(`/room/${room.code}`);
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerName.trim() || !roomCode.trim()) {
      setError("Please enter your name and room code!");
      return;
    }
    setLoading(true);
    setError("");

    // 1. Find the room
    const { data: room, error: roomError } = await supabase
      .from('rooms')
      .select('id, status')
      .eq('code', roomCode.toUpperCase())
      .single();

    if (roomError || !room) {
      setError("Room not found!");
      setLoading(false);
      return;
    }

    if (room.status !== 'LOBBY') {
      setError("Game is already in progress!");
      setLoading(false);
      return;
    }

    // 2. Join as player
    const { data: player, error: playerError } = await supabase
      .from('players')
      .insert([{ room_id: room.id, name: playerName, is_host: false }])
      .select()
      .single();

    if (playerError) {
      setError("Failed to join room.");
      setLoading(false);
      return;
    }

    localStorage.setItem('pulse_player_id', player.id);
    router.push(`/room/${roomCode.toUpperCase()}`);
  };

  return (
    <main className="min-h-screen bg-[#09090b] flex items-center justify-center p-4 overflow-hidden relative">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40vw] h-[40vw] bg-pink-600/10 rounded-full blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40vw] h-[40vw] bg-cyan-600/10 rounded-full blur-[120px]" />
      </div>

      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md relative z-10"
      >
        <div className="text-center mb-12">
          <h1 className="text-6xl font-black text-transparent bg-clip-text bg-linear-to-br from-white to-neutral-600 tracking-tighter uppercase italic drop-shadow-[0_0_20px_rgba(255,255,255,0.1)]">
            Pulse<br/>Cards
          </h1>
          <p className="text-neutral-500 mt-4 font-mono uppercase tracking-widest text-xs">
            High stakes social deduction
          </p>
        </div>

        <div className="bg-black/60 backdrop-blur-2xl border border-white/5 p-8 rounded-[32px] shadow-2xl">
          <div className="space-y-6">
            <div>
              <label className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-3 block ml-2">
                Identify Yourself
              </label>
              <input 
                type="text" 
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="ENTER NAME"
                className="w-full bg-white/5 border-2 border-white/5 focus:border-white/20 text-white rounded-2xl p-4 font-bold outline-none transition-all placeholder:text-white/20"
              />
            </div>

            <div className="h-px w-full bg-linear-to-r from-transparent via-white/10 to-transparent my-6" />

            <form onSubmit={handleJoinRoom} className="space-y-3">
              <label className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest block ml-2">
                Join Match
              </label>
              <div className="flex gap-2">
                <input 
                  type="text" 
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  maxLength={6}
                  placeholder="ROOM CODE"
                  className="w-full bg-white/5 border-2 border-white/5 focus:border-white/20 text-white rounded-2xl p-4 font-bold outline-none transition-all placeholder:text-white/20 uppercase tracking-widest text-center"
                />
                <button 
                  type="submit"
                  disabled={loading}
                  className="bg-white text-black px-6 rounded-2xl font-bold hover:bg-neutral-200 transition-colors flex items-center justify-center disabled:opacity-50"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </div>
            </form>

            <div className="text-center text-[10px] font-mono text-neutral-600 uppercase tracking-widest my-6">
              — OR —
            </div>

            <button 
              onClick={handleCreateRoom}
              disabled={loading}
              className="w-full bg-linear-to-r from-pink-600 to-rose-600 text-white p-5 rounded-2xl font-bold tracking-widest uppercase flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50 relative overflow-hidden group shadow-[0_0_30px_rgba(225,29,72,0.3)]"
            >
              <div className="absolute inset-0 bg-white/20 group-hover:translate-x-full transition-transform -translate-x-full duration-500 skew-x-12" />
              <Plus className="w-5 h-5" />
              Host New Match
            </button>

            {error && (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-red-400 text-xs font-mono text-center border border-red-500/20 bg-red-500/10 p-4 rounded-xl mt-4"
              >
                {error}
              </motion.div>
            )}
          </div>
        </div>
      </motion.div>
    </main>
  );
}
