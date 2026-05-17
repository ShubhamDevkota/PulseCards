/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence } from "framer-motion";
import { Send, UserX } from "lucide-react";

export default function ImposterWord({ gameState, players, me }: any) {
  const isHost = me.is_host;
  const isImposter = gameState.imposter_id === me.id;
  const stateData = gameState.state_data || {};
  const currentRound = stateData.current_round || 1;
  const turnsTaken = stateData.turns_taken || 0;
  const votesTaken = stateData.votes_taken || 0;
  
  // Active player for clue giving
  const activePlayerIndex = turnsTaken % players.length;
  const activePlayer = players[activePlayerIndex];
  const isActive = activePlayer?.id === me.id;

  // Active player for turn-based voting
  const activeVoterIndex = votesTaken % players.length;
  const activeVoter = players[activeVoterIndex];
  const isMyVoteTurn = activeVoter?.id === me.id;

  const [myWord, setMyWord] = useState("");
  const [vote, setVote] = useState<string | null>(null);

  const [prevPhase, setPrevPhase] = useState(gameState.phase);
  if (gameState.phase !== prevPhase) {
    setPrevPhase(gameState.phase);
    if (gameState.phase === 'PLAYING') {
      setVote(null);
    }
  }

  useEffect(() => {
    if (gameState.phase === 'STARTING' && isHost) {
      const initGame = async () => {
        const roundNum = stateData.current_round || 1;
        if (roundNum > 3) {
           await supabase.from('game_states').update({ phase: 'GAME_OVER' }).eq('id', gameState.id);
           return;
        }

        // Ensure no player is imposter twice across rounds by tracking previous imposters
        const prevImposters = stateData.previous_imposters || [];
        let eligiblePlayers = players.filter((p: any) => !prevImposters.includes(p.id));
        if (eligiblePlayers.length === 0) {
           eligiblePlayers = players; // Fallback if all players have been imposter
        }

        // Use Web Crypto API for true cryptographic randomness instead of Math.random()
        const randomBuffer = new Uint32Array(1);
        window.crypto.getRandomValues(randomBuffer);
        const randomIndex = randomBuffer[0] % eligiblePlayers.length;
        const imposter = eligiblePlayers[randomIndex];
        
        // Fetch random word
        const { data: prompts } = await supabase.from('prompts').select('content').eq('game_type', 'IMPOSTER_WORD');
        const randomPrompt = prompts && prompts.length > 0 ? prompts[Math.floor(Math.random() * prompts.length)].content : "GHOST";

        await supabase.from('game_states').update({
          phase: 'PLAYING',
          imposter_id: imposter.id,
          hidden_value: randomPrompt,
          state_data: {
            current_round: roundNum,
            turns_taken: 0,
            votes_taken: 0,
            previous_imposters: [...prevImposters, imposter.id],
            clues: [], // Array of { playerId, word }
            votes: {} // playerId -> votedForId
          }
        }).eq('id', gameState.id);
      };
      initGame();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.phase, isHost]);

  const submitWord = async () => {
    if (!myWord.trim()) return;
    
    const newClues = [...(stateData.clues || []), { playerId: me.id, word: myWord.trim() }];
    const nextTurns = turnsTaken + 1;
    
    const updates: any = {
      state_data: { ...stateData, clues: newClues, turns_taken: nextTurns }
    };

    if (nextTurns >= players.length) {
      updates.phase = 'VOTING';
      updates.state_data.votes_taken = 0;
      updates.state_data.votes = {};
    }

    await supabase.from('game_states').update(updates).eq('id', gameState.id);
    setMyWord("");
  };

  const submitVote = async (targetId: string) => {
    if (!isMyVoteTurn) return; // Prevent voting out of turn
    
    setVote(targetId);
    const newVotes = { ...(stateData.votes || {}), [me.id]: targetId };
    const nextVotesTaken = votesTaken + 1;
    const updates: any = { 
       state_data: { ...stateData, votes: newVotes, votes_taken: nextVotesTaken } 
    };
    
    if (nextVotesTaken >= players.length) {
      updates.phase = 'RESULTS';
      
      // Calculate scores based on new voting system rules
      const imposterId = gameState.imposter_id;
      const normalCount = players.filter((p: any) => p.id !== imposterId).length;
      const scoreUpdates: Record<string, number> = {};
      players.forEach((p: any) => scoreUpdates[p.id] = 0);
      
      let imposterVotes = 0;
      const votersForImposter: string[] = [];

      Object.entries(newVotes).forEach(([voterId, votedId]) => {
         if (voterId === imposterId) return; // Imposter's own vote does not count towards imposterVotes
         if (votedId === imposterId) {
             imposterVotes += 1;
             votersForImposter.push(voterId);
         }
      });

      if (imposterVotes === normalCount) {
         // Rule 3: if imposter gets voted by all the player they all get 2 points
         votersForImposter.forEach(voterId => {
            scoreUpdates[voterId] += 2;
         });
      } else if (imposterVotes > normalCount / 2) {
         // Rule 2: if the majority player vote imposter imposter gets no points and each person who voted for imposter they all get 1 points each
         votersForImposter.forEach(voterId => {
            scoreUpdates[voterId] += 1;
         });
      } else {
         // Rule 1: if the imposter doesn't get majority of the votes above 50% then he gets 3 points and the minority who voted for him will get 1 point each
         scoreUpdates[imposterId] += 3;
         votersForImposter.forEach(voterId => {
            scoreUpdates[voterId] += 1;
         });
      }
      
      updates.state_data.scores_awarded = scoreUpdates;
      
      // Apply scores to DB
      for (const [pId, amount] of Object.entries(scoreUpdates)) {
         if (amount > 0) {
            const { data: pData } = await supabase.from('players').select('score').eq('id', pId).single();
            if (pData) {
               await supabase.from('players').update({ score: pData.score + amount }).eq('id', pId);
            }
         }
      }
    }
    
    await supabase.from('game_states').update(updates).eq('id', gameState.id);
  };

  const nextRound = async () => {
     const nextRoundNum = currentRound + 1;
     if (nextRoundNum > 3) {
        await supabase.from('game_states').update({ phase: 'GAME_OVER' }).eq('id', gameState.id);
     } else {
        await supabase.from('game_states').update({ 
           phase: 'STARTING',
           state_data: {
              ...stateData,
              current_round: nextRoundNum
           }
        }).eq('id', gameState.id);
     }
  };

  if (gameState.phase === 'STARTING') {
    return <div className="text-center font-mono tracking-widest text-orange-500 animate-pulse mt-20">INITIALIZING ROUND {currentRound}...</div>;
  }

  return (
    <div className="w-full max-w-2xl mx-auto mt-8 flex flex-col items-center">
      {/* HEADER */}
      <div className="text-center mb-8 w-full">
         <h2 className="text-3xl font-black italic text-transparent bg-clip-text bg-linear-to-br from-orange-400 to-amber-600 uppercase tracking-tighter drop-shadow-[0_0_15px_rgba(245,158,11,0.3)]">Imposter Word</h2>
         <div className="text-xs font-mono text-neutral-400 uppercase tracking-widest mt-1">Round {currentRound} of 3</div>
         
         {gameState.phase !== 'RESULTS' && (
            <div className={`border rounded-2xl p-6 mt-6 shadow-lg transition-colors ${isImposter ? 'bg-red-950/40 border-red-500/30' : 'bg-black/40 border-white/5'}`}>
               <div className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">Secret Word</div>
               {isImposter ? (
                  <div className="text-2xl font-black text-red-500 tracking-widest uppercase">YOU ARE THE IMPOSTER</div>
               ) : (
                  <div className="text-4xl font-black text-white tracking-widest uppercase">{gameState.hidden_value}</div>
               )}
            </div>
         )}
      </div>

      <AnimatePresence mode="wait">
         {/* PLAYING PHASE */}
         {gameState.phase === 'PLAYING' && (
            <motion.div key="playing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="w-full space-y-6">
               <div className="flex justify-between items-center text-xs font-mono text-neutral-400 uppercase tracking-widest px-4">
                  <span>Clues: {stateData.clues?.length || 0} / {players.length}</span>
                  <span>Turn: {activePlayer?.name}</span>
               </div>
               
               <div className="bg-black/60 backdrop-blur-xl border border-white/10 p-8 rounded-[32px]">
                  {isActive ? (
                     <div className="space-y-6 text-center">
                        <h3 className="text-xl font-bold">Your Turn</h3>
                        <p className="text-xs text-neutral-400 font-mono">Submit a one-word clue that relates to the secret.</p>
                        <input 
                           type="text" 
                           value={myWord}
                           onChange={(e) => setMyWord(e.target.value)}
                           placeholder="Type one word..."
                           className="w-full bg-white/5 border-2 border-white/10 focus:border-orange-500/50 text-white rounded-xl p-5 text-center font-bold text-lg outline-none transition-all"
                           onKeyDown={(e) => e.key === 'Enter' && submitWord()}
                        />
                        <button 
                           onClick={submitWord}
                           disabled={!myWord.trim()}
                           className="w-full bg-linear-to-r from-orange-500 to-amber-600 text-white p-4 rounded-xl font-bold uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                           <Send className="w-4 h-4" /> Submit Word
                        </button>
                     </div>
                  ) : (
                     <div className="text-center p-8">
                        <div className="w-8 h-8 rounded-full border-t-2 border-orange-500 animate-spin mx-auto mb-4" />
                        <div className="font-mono text-sm text-neutral-400 uppercase tracking-widest">Waiting for {activePlayer?.name}...</div>
                     </div>
                  )}
               </div>

               {/* CLUES HISTORY */}
               {stateData.clues && stateData.clues.length > 0 && (
                  <div className="bg-white/2 border border-white/5 rounded-2xl p-6">
                     <h4 className="text-xs font-mono text-neutral-500 uppercase tracking-widest mb-4">Clues So Far</h4>
                     <div className="grid grid-cols-2 gap-4">
                        {stateData.clues.map((c: any, i: number) => {
                           const pName = players.find((p: any) => p.id === c.playerId)?.name;
                           return (
                              <div key={i} className="bg-black/40 p-3 rounded-lg border border-white/5 flex flex-col">
                                 <span className="text-[10px] text-neutral-500 font-mono">{pName}</span>
                                 <span className="font-bold text-orange-100">{c.word}</span>
                              </div>
                           );
                        })}
                     </div>
                  </div>
               )}
            </motion.div>
         )}

         {/* VOTING PHASE */}
         {gameState.phase === 'VOTING' && (
            <motion.div key="voting" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full space-y-6">
               <div className="flex justify-between items-center text-xs font-mono text-neutral-400 uppercase tracking-widest px-4">
                  <span>Votes Cast: {votesTaken} / {players.length}</span>
                  <span>Voting Turn: {activeVoter?.name}</span>
               </div>

               <div className="bg-black/60 backdrop-blur-xl border border-white/10 p-8 rounded-[32px] text-center">
                  <h3 className="text-2xl font-bold mb-2 text-red-400">Time to Vote!</h3>
                  <p className="text-xs text-neutral-400 font-mono mb-8 uppercase">Who is the Imposter?</p>

                  {isMyVoteTurn ? (
                     <>
                        <div className="text-sm font-bold text-orange-400 mb-6 animate-pulse">👉 IT IS YOUR TURN TO VOTE</div>
                        <div className="grid grid-cols-2 gap-4">
                           {players.map((p: any) => {
                              if (p.id === me.id) return null;
                              const isVoted = vote === p.id;
                              return (
                                 <button 
                                    key={p.id}
                                    onClick={() => submitVote(p.id)}
                                    disabled={!!vote}
                                    className={`p-6 rounded-2xl border transition-all flex flex-col items-center gap-3
                                       ${isVoted ? 'bg-red-500/20 border-red-500 text-white' : 'bg-white/5 border-white/5 hover:border-white/20 hover:bg-white/10 disabled:opacity-50'}
                                    `}
                                 >
                                    <div className="w-12 h-12 rounded-full bg-black/50 flex items-center justify-center">
                                       <UserX className={`w-6 h-6 ${isVoted ? 'text-red-500' : 'text-neutral-500'}`} />
                                    </div>
                                    <span className="font-bold text-lg">{p.name}</span>
                                 </button>
                              );
                           })}
                        </div>
                     </>
                  ) : (
                     <div className="text-center p-8 space-y-4">
                        <div className="w-8 h-8 rounded-full border-t-2 border-red-500 animate-spin mx-auto" />
                        <div className="font-mono text-sm text-neutral-300 uppercase tracking-widest">Waiting for {activeVoter?.name} to vote...</div>
                     </div>
                  )}

                  {/* SHOW WHO HAS VOTED SO FAR */}
                  <div className="mt-8 pt-6 border-t border-white/10 grid grid-cols-2 gap-4 text-left">
                     {players.map((p: any) => {
                        const hasVoted = stateData.votes && stateData.votes[p.id];
                        return (
                           <div key={p.id} className="bg-black/40 p-3 rounded-xl border border-white/5 flex justify-between items-center text-xs font-mono">
                              <span className="text-neutral-400">{p.name}</span>
                              {hasVoted ? <span className="text-green-400 font-bold">Voted</span> : <span className="text-neutral-600">Waiting</span>}
                           </div>
                        );
                     })}
                  </div>
               </div>
            </motion.div>
         )}

         {/* RESULTS PHASE */}
         {gameState.phase === 'RESULTS' && (
            <motion.div key="results" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full space-y-6 text-center">
               <div className="bg-black/60 p-10 rounded-[32px] border border-white/10">
                  <h3 className="text-xs font-mono text-neutral-500 uppercase tracking-widest mb-4">The Imposter Was</h3>
                  <div className="text-5xl font-black text-red-500 uppercase tracking-widest mb-8 drop-shadow-[0_0_20px_rgba(239,68,68,0.5)]">
                     {players.find((p: any) => p.id === gameState.imposter_id)?.name}
                  </div>

                  <div className="grid grid-cols-2 gap-4 mb-8">
                     {players.map((p: any) => {
                        const awarded = stateData.scores_awarded?.[p.id] || 0;
                        return (
                           <div key={p.id} className="bg-white/5 p-4 rounded-xl border border-white/5 flex flex-col">
                              <span className="font-bold">{p.name}</span>
                              <span className="text-xs text-neutral-400 font-mono mt-1">
                                 {p.id === gameState.imposter_id 
                                    ? (awarded > 0 ? `Escaped majority (+${awarded})` : `Caught! (+0)`)
                                    : (stateData.votes?.[p.id] === gameState.imposter_id 
                                       ? (awarded === 2 ? `Unanimous Catch (+2)` : `Voted correctly (+1)`) 
                                       : `Voted wrong (+0)`)
                                 }
                              </span>
                           </div>
                        );
                     })}
                  </div>

                  {isHost && (
                     <button 
                        onClick={nextRound}
                        className="bg-white text-black px-8 py-4 rounded-xl font-black uppercase tracking-widest hover:bg-neutral-200 transition-colors w-full"
                     >
                        {currentRound < 3 ? `Start Round ${currentRound + 1}` : 'Finish Game'}
                     </button>
                  )}
               </div>
            </motion.div>
         )}
      </AnimatePresence>
    </div>
  );
}
