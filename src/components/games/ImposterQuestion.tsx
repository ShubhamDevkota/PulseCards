/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence } from "framer-motion";
import { Send, UserX, MessageSquare, Check, Clock } from "lucide-react";

export default function ImposterQuestion({ gameState, players, me }: any) {
  const isHost = me.is_host;
  const isImposter = gameState.imposter_id === me.id;
  const stateData = gameState.state_data || {};
  const myQuestion = isImposter ? stateData.imposter_question : stateData.normal_question;

  // Local state
  const [myAnswer, setMyAnswer] = useState("");
  const [chatMessage, setChatMessage] = useState("");
  const [vote, setVote] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(120);

  // Turn-based voting active player
  const votesTaken = stateData.votes_taken || 0;
  const activeVoterIndex = votesTaken % players.length;
  const activeVoter = players[activeVoterIndex];
  const isMyVoteTurn = activeVoter?.id === me.id;

  // Reset vote and timer when phase changes
  const [prevPhase, setPrevPhase] = useState(gameState.phase);
  if (gameState.phase !== prevPhase) {
    setPrevPhase(gameState.phase);
    if (gameState.phase === 'VOTING') {
      setVote(null);
    }
    if (gameState.phase === 'REVEAL') {
      setTimeLeft(120);
    }
  }

  useEffect(() => {
    if (gameState.phase === 'STARTING' && isHost) {
      const initGame = async () => {
        // Pick random imposter using Web Crypto API
        const randomBuffer = new Uint32Array(1);
        window.crypto.getRandomValues(randomBuffer);
        const randomIndex = randomBuffer[0] % players.length;
        const imposter = players[randomIndex];

        // Fetch questions
        const { data: prompts } = await supabase.from('prompts').select('content').eq('game_type', 'IMPOSTER_QUESTION');
        
        let normalQuestion = "How many glasses of beer can you drink?";
        let imposterQuestion = "What is your body count?";

        if (prompts && prompts.length > 0) {
           const randomPrompt = prompts[Math.floor(Math.random() * prompts.length)].content;
           try {
              const parsed = JSON.parse(randomPrompt);
              if (parsed.normal && parsed.imposter) {
                 normalQuestion = parsed.normal;
                 imposterQuestion = parsed.imposter;
              } else {
                 normalQuestion = randomPrompt;
                 const otherPrompts = prompts.filter(p => p.content !== randomPrompt);
                 imposterQuestion = otherPrompts.length > 0 ? otherPrompts[Math.floor(Math.random() * otherPrompts.length)].content : "What is your body count?";
              }
           } catch {
              normalQuestion = randomPrompt;
              const otherPrompts = prompts.filter(p => p.content !== randomPrompt);
              imposterQuestion = otherPrompts.length > 0 ? otherPrompts[Math.floor(Math.random() * otherPrompts.length)].content : "What is your body count?";
           }
        }

        await supabase.from('game_states').update({
          phase: 'PLAYING',
          imposter_id: imposter.id,
          hidden_value: 'HIDDEN',
          state_data: {
            normal_question: normalQuestion,
            imposter_question: imposterQuestion,
            answers: {}, // playerId -> number string
            chats: [], // Array of { senderName, text, time }
            ready_to_vote: {}, // playerId -> boolean
            votes: {}, // playerId -> votedForId
            votes_taken: 0
          }
        }).eq('id', gameState.id);
      };
      initGame();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.phase, isHost]);

  // 120 second timer during REVEAL phase
  useEffect(() => {
    let timer: any = null;
    if (gameState.phase === 'REVEAL') {
      timer = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            if (isHost) {
              // Auto transition to VOTING when timer expires
              supabase.from('game_states').update({ 
                 phase: 'VOTING',
                 state_data: { ...stateData, votes_taken: 0, votes: {} }
              }).eq('id', gameState.id);
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.phase, isHost]);

  const submitAnswer = async () => {
    if (!myAnswer.trim()) return;
    const newAnswers = { ...(stateData.answers || {}), [me.id]: myAnswer.trim() };
    const updates: any = { state_data: { ...stateData, answers: newAnswers } };

    if (Object.keys(newAnswers).length === players.length) {
      updates.phase = 'REVEAL';
    }

    await supabase.from('game_states').update(updates).eq('id', gameState.id);
  };

  const sendChatMessage = async () => {
    if (!chatMessage.trim()) return;
    const newChats = [
       ...(stateData.chats || []), 
       { senderName: me.name, text: chatMessage.trim(), time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
    ];
    await supabase.from('game_states').update({
       state_data: { ...stateData, chats: newChats }
    }).eq('id', gameState.id);
    setChatMessage("");
  };

  const toggleReadyToVote = async () => {
    const isReady = !stateData.ready_to_vote?.[me.id];
    const newReady = { ...(stateData.ready_to_vote || {}), [me.id]: isReady };
    const updates: any = { state_data: { ...stateData, ready_to_vote: newReady } };

    if (Object.keys(newReady).filter(id => newReady[id]).length === players.length) {
      updates.phase = 'VOTING';
      updates.state_data.votes_taken = 0;
      updates.state_data.votes = {};
    }

    await supabase.from('game_states').update(updates).eq('id', gameState.id);
  };

  const submitVote = async (targetId: string) => {
    if (!isMyVoteTurn) return;
    
    setVote(targetId);
    const newVotes = { ...(stateData.votes || {}), [me.id]: targetId };
    const nextVotesTaken = votesTaken + 1;
    const updates: any = { 
       state_data: { ...stateData, votes: newVotes, votes_taken: nextVotesTaken } 
    };
    
    if (nextVotesTaken >= players.length) {
      updates.phase = 'RESULTS';
      
      // Calculate scores based on dynamic voting system rules
      const imposterId = gameState.imposter_id;
      const normalCount = players.filter((p: any) => p.id !== imposterId).length;
      const scoreUpdates: Record<string, number> = {};
      players.forEach((p: any) => scoreUpdates[p.id] = 0);
      
      let imposterVotes = 0;
      const votersForImposter: string[] = [];

      Object.entries(newVotes).forEach(([voterId, votedId]) => {
         if (voterId === imposterId) return;
         if (votedId === imposterId) {
             imposterVotes += 1;
             votersForImposter.push(voterId);
         }
      });

      if (imposterVotes === normalCount) {
         votersForImposter.forEach(voterId => scoreUpdates[voterId] += 2);
      } else if (imposterVotes > normalCount / 2) {
         votersForImposter.forEach(voterId => scoreUpdates[voterId] += 1);
      } else {
         scoreUpdates[imposterId] += 3;
         votersForImposter.forEach(voterId => scoreUpdates[voterId] += 1);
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

  const endGame = async () => {
     await supabase.from('game_states').update({ phase: 'GAME_OVER' }).eq('id', gameState.id);
  };

  if (gameState.phase === 'STARTING') {
    return <div className="text-center font-mono tracking-widest text-pink-500 animate-pulse mt-20">ASSIGNING QUESTIONS...</div>;
  }

  return (
    <div className="w-full max-w-2xl mx-auto mt-8 flex flex-col items-center pb-12">
      {/* HEADER */}
      <div className="text-center mb-8 w-full">
         <h2 className="text-3xl font-black italic text-transparent bg-clip-text bg-linear-to-br from-pink-400 to-red-600 uppercase tracking-tighter drop-shadow-[0_0_15px_rgba(244,63,94,0.3)]">Imposter Question</h2>
         <p className="text-xs font-mono text-neutral-400 uppercase tracking-widest mt-1">Context Deception Challenge</p>
      </div>

      <AnimatePresence mode="wait">
         {/* PLAYING (ANSWERING) PHASE */}
         {gameState.phase === 'PLAYING' && (
            <motion.div key="playing" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="w-full space-y-6">
               <div className="bg-black/60 backdrop-blur-xl border border-white/10 p-8 rounded-[32px] text-center shadow-xl">
                  <div className="text-[10px] font-mono text-pink-500 uppercase tracking-widest mb-3">Your Secret Question</div>
                  <h3 className="text-2xl font-black italic text-white mb-6">&quot;{myQuestion}&quot;</h3>
                  <p className="text-xs text-neutral-400 font-mono mb-6">Answer ONLY with a number.</p>

                  {stateData.answers?.[me.id] ? (
                     <div className="py-8 border-t border-white/10">
                        <Check className="w-12 h-12 text-green-400 mx-auto mb-4 animate-bounce" />
                        <div className="font-bold text-lg">Answer Locked!</div>
                        <div className="text-xs text-neutral-500 font-mono mt-2">Waiting for other players...</div>
                     </div>
                  ) : (
                     <div className="space-y-6 max-w-sm mx-auto">
                        <input 
                           type="number" 
                           placeholder="Enter number..."
                           value={myAnswer}
                           onChange={(e) => setMyAnswer(e.target.value)}
                           className="w-full bg-white/5 border-2 border-white/10 focus:border-pink-500/50 text-white rounded-xl p-5 text-center font-bold text-2xl outline-none transition-all"
                           onKeyDown={(e) => e.key === 'Enter' && submitAnswer()}
                        />
                        <button 
                           onClick={submitAnswer}
                           disabled={!myAnswer.trim()}
                           className="w-full bg-linear-to-r from-pink-600 to-red-600 text-white p-4 rounded-xl font-bold uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-pink-500/20"
                        >
                           <Send className="w-4 h-4" /> Lock Answer
                        </button>
                     </div>
                  )}
               </div>

               {/* SHOW WHO ANSWERED */}
               <div className="bg-white/5 border border-white/5 rounded-2xl p-6">
                  <h4 className="text-xs font-mono text-neutral-500 uppercase tracking-widest mb-4">Player Status</h4>
                  <div className="grid grid-cols-2 gap-4">
                     {players.map((p: any) => (
                        <div key={p.id} className="bg-black/40 p-3 rounded-xl border border-white/5 flex justify-between items-center text-xs font-mono">
                           <span className="text-neutral-300">{p.name}</span>
                           {stateData.answers?.[p.id] ? <span className="text-green-400 font-bold">Answered</span> : <span className="text-neutral-600 animate-pulse">Thinking...</span>}
                        </div>
                     ))}
                  </div>
               </div>
            </motion.div>
         )}

         {/* REVEAL & DISCUSSION PHASE */}
         {gameState.phase === 'REVEAL' && (
            <motion.div key="reveal" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full space-y-6">
               {/* ALL ANSWERS REVEALED */}
               <div className="bg-black/60 backdrop-blur-xl border border-pink-500/30 p-8 rounded-[32px] text-center shadow-[0_0_30px_rgba(244,63,94,0.15)]">
                  <div className="flex justify-center items-center mb-6 border-b border-white/10 pb-4">
                     <span className="text-xs font-mono text-pink-400 uppercase tracking-widest flex items-center gap-2">
                        <Clock className="w-4 h-4 animate-pulse" /> Discussion Timer: {timeLeft}s
                     </span>
                  </div>

                  <h3 className="text-xl font-bold mb-6 text-white">The Answers Are In!</h3>

                  <div className="grid grid-cols-2 gap-4 mb-8">
                     {players.map((p: any) => (
                        <div key={p.id} className="bg-white/5 p-6 rounded-2xl border border-white/10 flex flex-col items-center gap-2">
                           <span className="text-xs font-mono text-neutral-400 uppercase tracking-widest">{p.name}</span>
                           <span className="text-4xl font-black text-pink-500 drop-shadow-[0_0_15px_rgba(244,63,94,0.4)]">{stateData.answers?.[p.id]}</span>
                        </div>
                     ))}
                  </div>

                  {/* ONLY NORMAL QUESTION REVEALED */}
                  <div className="space-y-4 pt-6 border-t border-white/10 text-center">
                     <div className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">Revealed Group Question</div>
                     <div className="bg-white/5 p-5 rounded-2xl border border-white/5 flex flex-col gap-2">
                        <span className="text-xs font-mono text-cyan-400 uppercase tracking-widest">Asked to the Group</span>
                        <span className="text-xl font-bold text-white">&quot;{stateData.normal_question}&quot;</span>
                     </div>
                  </div>
               </div>

               {/* GROUP CHAT WITH READY TO VOTE BUTTON */}
               <div className="bg-black/60 backdrop-blur-xl border border-white/10 rounded-[32px] p-6 flex flex-col h-96 shadow-xl">
                  <div className="flex items-center justify-between mb-4 border-b border-white/10 pb-4">
                     <div className="flex items-center gap-2 text-xs font-mono text-neutral-400 uppercase tracking-widest">
                        <MessageSquare className="w-4 h-4 text-pink-500" /> Group Discussion Chat
                     </div>
                     <button
                        onClick={toggleReadyToVote}
                        className={`px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-widest transition-all ${stateData.ready_to_vote?.[me.id] ? 'bg-green-500/20 text-green-400 border border-green-500/40 shadow-lg shadow-green-500/10' : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'}`}
                     >
                        {stateData.ready_to_vote?.[me.id] ? '✓ Ready to Vote' : 'Ready to Vote'}
                     </button>
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-3 pr-2 mb-4 scrollbar-thin scrollbar-thumb-white/10">
                     {stateData.chats && stateData.chats.length > 0 ? (
                        stateData.chats.map((c: any, i: number) => (
                           <div key={i} className={`flex flex-col ${c.senderName === me.name ? 'items-end' : 'items-start'}`}>
                              <div className="flex items-baseline gap-2 mb-1">
                                 <span className="text-[10px] font-mono text-neutral-500">{c.senderName}</span>
                                 <span className="text-[8px] font-mono text-neutral-600">{c.time}</span>
                              </div>
                              <div className={`px-4 py-3 rounded-2xl text-sm max-w-[85%] ${c.senderName === me.name ? 'bg-pink-600 text-white rounded-br-none' : 'bg-white/10 text-white rounded-bl-none'}`}>
                                 {c.text}
                              </div>
                           </div>
                        ))
                     ) : (
                        <div className="h-full flex items-center justify-center text-xs font-mono text-neutral-600 uppercase tracking-widest">
                           No messages yet. Start discussing!
                        </div>
                     )}
                  </div>

                  <div className="flex gap-2 pt-2 border-t border-white/10">
                     <input 
                        type="text" 
                        placeholder="Type a message..."
                        value={chatMessage}
                        onChange={(e) => setChatMessage(e.target.value)}
                        className="flex-1 bg-white/5 border border-white/10 focus:border-pink-500/50 text-white rounded-xl p-3 text-sm outline-none transition-all"
                        onKeyDown={(e) => e.key === 'Enter' && sendChatMessage()}
                     />
                     <button 
                        onClick={sendChatMessage}
                        disabled={!chatMessage.trim()}
                        className="bg-pink-600 text-white px-5 rounded-xl font-bold hover:bg-pink-500 transition-colors disabled:opacity-50 flex items-center justify-center"
                     >
                        <Send className="w-4 h-4" />
                     </button>
                  </div>
               </div>
            </motion.div>
         )}

         {/* VOTING PHASE */}
         {gameState.phase === 'VOTING' && (
            <motion.div key="voting" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full space-y-6">
               <div className="flex justify-between items-center text-xs font-mono text-neutral-400 uppercase tracking-widest px-4">
                  <span>Votes Cast: {votesTaken} / {players.length}</span>
                  <span>Voting Turn: {activeVoter?.name}</span>
               </div>

               <div className="bg-black/60 backdrop-blur-xl border border-white/10 p-8 rounded-[32px] text-center shadow-xl">
                  <h3 className="text-2xl font-bold mb-2 text-red-400">Time to Vote!</h3>
                  <p className="text-xs text-neutral-400 font-mono mb-8 uppercase">Who is the Imposter?</p>

                  {isMyVoteTurn ? (
                     <>
                        <div className="text-sm font-bold text-pink-400 mb-6 animate-pulse">👉 IT IS YOUR TURN TO VOTE</div>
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
                                       ${isVoted ? 'bg-red-500/20 border-red-500 text-white shadow-lg shadow-red-500/20' : 'bg-white/5 border-white/5 hover:border-white/20 hover:bg-white/10 disabled:opacity-50'}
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
               <div className="bg-black/60 p-10 rounded-[32px] border border-white/10 shadow-xl">
                  <h3 className="text-xs font-mono text-neutral-500 uppercase tracking-widest mb-4">The Imposter Was</h3>
                  <div className="text-5xl font-black text-red-500 uppercase tracking-widest mb-4 drop-shadow-[0_0_20px_rgba(239,68,68,0.5)]">
                     {players.find((p: any) => p.id === gameState.imposter_id)?.name}
                  </div>

                  {/* REVEAL BOTH QUESTIONS */}
                  <div className="grid grid-cols-2 gap-4 mb-8 text-left border-t border-b border-white/10 py-6 my-6">
                     <div className="bg-white/5 p-4 rounded-xl border border-white/5 flex flex-col gap-1">
                        <span className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest">Normal Question</span>
                        <span className="text-sm font-bold text-white">&quot;{stateData.normal_question}&quot;</span>
                     </div>
                     <div className="bg-white/5 p-4 rounded-xl border border-white/5 flex flex-col gap-1">
                        <span className="text-[10px] font-mono text-red-400 uppercase tracking-widest">Imposter Question</span>
                        <span className="text-sm font-bold text-white">&quot;{stateData.imposter_question}&quot;</span>
                     </div>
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
                        onClick={endGame}
                        className="bg-white text-black px-8 py-4 rounded-xl font-black uppercase tracking-widest hover:bg-neutral-200 transition-colors w-full shadow-lg shadow-white/10"
                     >
                        Finish Game
                     </button>
                  )}
               </div>
            </motion.div>
         )}
      </AnimatePresence>
    </div>
  );
}
