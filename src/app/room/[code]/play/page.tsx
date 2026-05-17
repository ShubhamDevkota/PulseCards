"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { use } from "react";
import WavelengthGame from "@/components/games/Wavelength";
import ImposterWordGame from "@/components/games/ImposterWord";
import ImposterQuestionGame from "@/components/games/ImposterQuestion";

export default function PlayPhase(props: { params: Promise<{ code: string }> }) {
  const params = use(props.params);
  const router = useRouter();
  const [gameState, setGameState] = useState<{ id: string; current_game: string; phase: string } | null>(null);
  const [players, setPlayers] = useState<{ id: string; name: string; is_host: boolean; score?: number }[]>([]);
  const [me, setMe] = useState<{ id: string; name: string; is_host: boolean } | null>(null);
  const [room, setRoom] = useState<{ id: string; status: string; game_order?: string } | null>(null);
  
  useEffect(() => {
    const code = params.code;
    const fetchGameState = async () => {
      // Get Room first
      const { data: roomData } = await supabase
        .from('rooms')
        .select('*')
        .eq('code', code)
        .single();
        
      if (!roomData || roomData.status !== 'PLAYING') {
         router.push(`/room/${code}`);
         return;
      }
      setRoom(roomData);
      
      const { data: state } = await supabase
        .from('game_states')
        .select('*')
        .eq('room_id', roomData.id)
        .single();
        
      if (state) setGameState(state);

      // Get players
      const { data: playersData } = await supabase
        .from('players')
        .select('*')
        .eq('room_id', roomData.id)
        .order('created_at', { ascending: true });
        
      if (playersData) {
         setPlayers(playersData);
         const playerId = localStorage.getItem('pulse_player_id');
         setMe(playersData.find(p => p.id === playerId));
      }
    };

    fetchGameState();
    
    // Subscribe to changes in game_states
    const channel = supabase.channel(`play_state_${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_states' }, () => {
         fetchGameState();
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'rooms' }, () => {
         router.push('/'); // Terminated
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [params.code, router]);

  if (!gameState || !me || !room) return <div className="min-h-screen bg-[#09090b] flex items-center justify-center text-white font-mono text-sm uppercase tracking-widest">LOADING STATE...</div>;

  return (
    <main className="min-h-screen bg-[#09090b] text-white font-sans overflow-x-hidden">
       {gameState.phase === 'GAME_OVER' ? (
          <div className="flex flex-col items-center justify-center min-h-screen p-6 text-center space-y-6">
             <h1 className="text-4xl font-black italic uppercase tracking-widest text-transparent bg-clip-text bg-linear-to-br from-white to-neutral-500">
                Game Finished
             </h1>
             <p className="text-neutral-400 font-mono">Scores have been updated.</p>
             {me.is_host ? (
                <button 
                   onClick={async () => {
                      const order = JSON.parse(room.game_order || '[]');
                      const currentIndex = order.indexOf(gameState.current_game);
                      if (currentIndex + 1 < order.length) {
                         const nextGame = order[currentIndex + 1];
                         await supabase.from('game_states').update({ 
                            current_game: nextGame, 
                            phase: 'STARTING', 
                            state_data: {}, 
                            turn_player_id: null, 
                            imposter_id: null, 
                            hidden_value: null 
                         }).eq('id', gameState.id);
                      } else {
                         await supabase.from('rooms').update({ status: 'FINISHED' }).eq('id', room.id);
                         router.push(`/room/${params.code}/results`);
                      }
                   }}
                   className="bg-white text-black px-8 py-4 rounded-xl font-black uppercase tracking-widest hover:bg-neutral-200 transition-colors"
                >
                   Start Next Game
                </button>
             ) : (
                <div className="text-xs font-mono text-neutral-500 uppercase tracking-widest animate-pulse">Waiting for host to proceed...</div>
             )}
          </div>
       ) : (
           <>
             {gameState.current_game === 'WAVELENGTH' && <WavelengthGame gameState={gameState} players={players} me={me} />}
             {gameState.current_game === 'IMPOSTER_WORD' && <ImposterWordGame gameState={gameState} players={players} me={me} />}
             {gameState.current_game === 'IMPOSTER_QUESTION' && <ImposterQuestionGame gameState={gameState} players={players} me={me} />}
          </>
       )}
    </main>
  );
}
