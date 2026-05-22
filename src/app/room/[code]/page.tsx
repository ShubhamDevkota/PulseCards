"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { motion } from "framer-motion";
import { Users, Copy, Check, Play, Trash2 } from "lucide-react";
import { use } from "react";

export default function RoomLobby(props: { params: Promise<{ code: string }> }) {
  const params = use(props.params);
  const router = useRouter();
  const [players, setPlayers] = useState<{ id: string; name: string; is_host: boolean }[]>([]);
  const [room, setRoom] = useState<{ id: string; code: string; status: string; game_order?: string } | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const code = params.code;
    const playerId = localStorage.getItem('pulse_player_id');

    if (!playerId) {
      router.push('/');
      return;
    }

    const fetchInitialData = async () => {
      // Get Room
      const { data: roomData, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('code', code)
        .single();

      if (roomError || !roomData) {
        router.push('/');
        return;
      }
      setRoom(roomData);

      // Get Players
      const { data: playersData } = await supabase
        .from('players')
        .select('*')
        .eq('room_id', roomData.id);
      
      if (playersData) setPlayers(playersData);

      // Check if host
      const me = playersData?.find(p => p.id === playerId);
      if (me?.is_host) setIsHost(true);
      
      setupRealtime(roomData.id);
    };

    fetchInitialData();

    let channel: ReturnType<typeof supabase.channel>;

    const setupRealtime = (roomId: string) => {
      if (channel) return;
      channel = supabase.channel(`room_${roomId}_${Math.random()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${roomId}` }, () => {
          fetchInitialData(); // Refetch players
        })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, () => {
           router.push('/'); // Room was terminated
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, (payload: { new: Record<string, unknown> }) => {
           if (payload.new.status === 'PLAYING') {
              router.push(`/room/${code}/play`);
           } else {
              setRoom(payload.new as unknown as { id: string; code: string; status: string; game_order?: string });
           }
        })
        .subscribe();
    }

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [params.code, router]);

  const handleCopy = () => {
    navigator.clipboard.writeText(params.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const terminateRoom = async () => {
    if (!room) return;
    // ON DELETE CASCADE will automatically delete players, states, submissions, and votes!
    await supabase.from('rooms').delete().eq('id', room.id);
  };

  let currentOrder: string[] = ["WAVELENGTH", "IMPOSTER_WORD", "IMPOSTER_QUESTION"];
  if (room?.game_order) {
    try {
      currentOrder = JSON.parse(room.game_order);
    } catch(e){}
  }

  const toggleGameInLobby = async (gameId: string) => {
    if (!room || !isHost) return;
    let newOrder = [...currentOrder];
    if (newOrder.includes(gameId)) {
      if (newOrder.length === 1) return; // Prevent removing the last game
      newOrder = newOrder.filter(id => id !== gameId);
    } else {
      newOrder.push(gameId);
    }
    // Optimistic update
    setRoom({ ...room, game_order: JSON.stringify(newOrder) });
    await supabase.from('rooms').update({ game_order: JSON.stringify(newOrder) }).eq('id', room.id);
  };

  const startGame = async () => {
    if (!room) return;
    
    let order: string[] = [];
    try {
      order = JSON.parse(room.game_order || '["WAVELENGTH", "IMPOSTER_WORD", "IMPOSTER_QUESTION"]');
    } catch (e) {
      order = ["WAVELENGTH", "IMPOSTER_WORD", "IMPOSTER_QUESTION"];
    }

    if (order.length === 0) {
      order = ["WAVELENGTH", "IMPOSTER_WORD", "IMPOSTER_QUESTION"];
    }
    
    // Create initial game state
    await supabase.from('game_states').insert([{
        room_id: room.id,
        current_game: order[0],
        phase: 'STARTING'
    }]);

    await supabase.from('rooms').update({ status: 'PLAYING', game_order: JSON.stringify(order) }).eq('id', room.id);
  };

  if (!room) return <div className="min-h-screen bg-[#09090b] flex items-center justify-center text-white font-mono text-sm uppercase tracking-widest">CONNECTING...</div>;

  return (
    <main className="min-h-screen bg-[#09090b] p-6 text-white font-sans flex flex-col items-center">
       <div className="w-full max-w-2xl mt-10 space-y-8 relative z-10">
         {/* HEADER */}
         <div className="flex justify-between items-end">
            <div>
              <h1 className="text-4xl font-black italic tracking-tighter uppercase mb-2 text-transparent bg-clip-text bg-linear-to-br from-white to-neutral-500">
                Lobby
              </h1>
              <div className="flex items-center gap-3 mt-4">
                 <div className="bg-white/5 px-6 py-3 rounded-2xl border border-white/5 font-mono tracking-widest text-2xl font-black flex items-center gap-4">
                    {room.code}
                    <button onClick={handleCopy} className="text-neutral-500 hover:text-white transition-colors">
                       {copied ? <Check className="w-6 h-6 text-green-400" /> : <Copy className="w-6 h-6" />}
                    </button>
                 </div>
              </div>
            </div>

            {isHost && (
              <button onClick={terminateRoom} className="text-red-500/50 hover:text-red-500 transition-colors flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest border border-red-500/20 px-3 py-2 rounded-lg bg-red-500/5">
                 <Trash2 className="w-3 h-3" /> Terminate Room
              </button>
            )}
         </div>

         {/* PLAYERS GRID */}
         <div className="grid grid-cols-2 gap-4 mt-8">
            {players.map((p) => (
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                key={p.id}
                className="bg-white/2 border border-white/5 rounded-[24px] p-8 flex flex-col items-center justify-center gap-4 relative overflow-hidden group"
              >
                 <div className="w-20 h-20 rounded-full bg-linear-to-br from-neutral-800 to-neutral-900 border-2 border-white/5 flex items-center justify-center group-hover:border-white/20 transition-colors">
                    <Users className="w-8 h-8 text-neutral-600 group-hover:text-neutral-300 transition-colors" />
                 </div>
                 <div className="text-xl font-bold tracking-wide">{p.name}</div>
                 {p.is_host && <div className="absolute top-4 right-4 text-[10px] font-mono text-cyan-400 border border-cyan-400/20 bg-cyan-400/10 px-3 py-1.5 rounded-full uppercase tracking-widest font-bold">Host</div>}
              </motion.div>
            ))}
            {/* Empty slots */}
            {Array.from({ length: Math.max(0, 4 - players.length) }).map((_, i) => (
               <div key={`empty-${i}`} className="bg-white/1 border border-white/5 border-dashed rounded-[24px] p-8 flex flex-col items-center justify-center text-neutral-700 gap-4">
                  <div className="w-20 h-20 rounded-full border-2 border-dashed border-neutral-800 flex items-center justify-center" />
                  <div className="text-[10px] font-mono tracking-widest uppercase">Waiting...</div>
               </div>
            ))}
         </div>

         {/* MATCH PLAYLIST */}
         <div className="mt-8 bg-white/2 border border-white/5 rounded-[24px] p-6 space-y-4">
            <div className="flex items-center justify-between">
               <div className="text-[10px] font-mono uppercase tracking-widest text-neutral-400">
                  Match Playlist {isHost ? "(Host can toggle)" : "(Set by host)"}
               </div>
               <div className="text-[10px] font-mono text-cyan-400 bg-cyan-500/10 border border-cyan-500/20 px-2.5 py-1 rounded-full font-bold">
                  {currentOrder.length} {currentOrder.length === 1 ? "Game" : "Games"} Selected
               </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
               {[
                  { id: "WAVELENGTH", name: "Wavelength", icon: "🌊", desc: "Psychic frequency" },
                  { id: "IMPOSTER_WORD", name: "Imposter Word", icon: "🕵️", desc: "Secret word deduction" },
                  { id: "IMPOSTER_QUESTION", name: "Imposter Q's", icon: "❓", desc: "Subtle Q&A bluffing" },
               ].map((g) => {
                  const isSelected = currentOrder.includes(g.id);
                  return (
                     <button
                        key={g.id}
                        type="button"
                        disabled={!isHost || (isSelected && currentOrder.length === 1)}
                        onClick={() => toggleGameInLobby(g.id)}
                        className={`p-4 rounded-2xl border flex flex-col gap-2 transition-all text-left relative overflow-hidden ${
                           isSelected 
                              ? "bg-white/10 border-white/20 text-white shadow-[0_0_20px_rgba(255,255,255,0.05)]" 
                              : "bg-white/2 border-white/5 text-neutral-600 grayscale hover:bg-white/5"
                        } ${isHost && !(isSelected && currentOrder.length === 1) ? "cursor-pointer hover:border-white/30" : "cursor-default"}`}
                     >
                        <div className="flex items-center justify-between w-full">
                           <span className="text-2xl">{g.icon}</span>
                           <div className={`w-4 h-4 rounded-full border flex items-center justify-center text-[10px] transition-colors ${
                              isSelected ? "bg-cyan-500 border-cyan-400 text-black font-bold" : "border-neutral-800 bg-transparent"
                           }`}>
                              {isSelected ? "✓" : ""}
                           </div>
                        </div>
                        <div>
                           <div className={`font-bold text-sm tracking-wide uppercase ${isSelected ? "text-white" : "text-neutral-500"}`}>
                              {g.name}
                           </div>
                           <div className="text-[10px] font-mono text-neutral-500 mt-0.5 line-clamp-1">
                              {g.desc}
                           </div>
                        </div>
                     </button>
                  );
               })}
            </div>
         </div>

         {/* START BUTTON */}
         <div className="pt-8">
           {isHost ? (
              <button 
                 onClick={startGame}
                 disabled={players.length < 1 /* Allow 1 for testing, normally 2 */}
                 className="w-full bg-linear-to-r from-cyan-600 to-blue-600 p-6 rounded-2xl font-black text-2xl tracking-widest uppercase flex items-center justify-center gap-3 shadow-[0_0_40px_rgba(8,145,178,0.2)] hover:shadow-[0_0_60px_rgba(8,145,178,0.4)] transition-all disabled:opacity-50 disabled:grayscale relative overflow-hidden group"
              >
                 <div className="absolute inset-0 bg-white/20 group-hover:translate-x-full transition-transform -translate-x-full duration-700 skew-x-12" />
                 <Play className="fill-white w-6 h-6" /> Start Match
              </button>
           ) : (
              <div className="w-full bg-white/2 p-6 rounded-2xl font-bold tracking-widest uppercase text-center text-neutral-500 border border-white/5 flex items-center justify-center gap-4 text-sm">
                 <div className="w-2 h-2 rounded-full bg-cyan-500 animate-pulse" /> Waiting for host to start...
              </div>
           )}
         </div>
       </div>
    </main>
  );
}
