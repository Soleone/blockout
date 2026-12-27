#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "LevelDesignCharacter.generated.h"

class ALevelDesignLadder;
class ALevelDesignLift;
class ALevelDesignSwitch;
class UCameraComponent;

/**
 * Generic playable first-person walker matching level-design DEFAULT_PLAYER measurements.
 * Handles WASD movement, mouse look, jump, [E] switch/lift interaction, and ladder climbing
 * with zero project input-asset setup required.
 */
UCLASS(Blueprintable)
class LEVELDESIGNRUNTIME_API ALevelDesignCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	ALevelDesignCharacter();
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;

private:
	UPROPERTY(VisibleAnywhere, Category = "Camera")
	TObjectPtr<UCameraComponent> FirstPersonCamera;

	float ForwardInput = 0.0f;
	float RightInput = 0.0f;
	bool bWDown = false;
	bool bSDown = false;
	bool bADown = false;
	bool bDDown = false;

	TWeakObjectPtr<ALevelDesignLadder> ActiveLadder;
	float LadderHeight = 0.0f;

	void OnWPressed() { bWDown = true; }
	void OnWReleased() { bWDown = false; }
	void OnSPressed() { bSDown = true; }
	void OnSReleased() { bSDown = false; }
	void OnAPressed() { bADown = true; }
	void OnAReleased() { bADown = false; }
	void OnDPressed() { bDDown = true; }
	void OnDReleased() { bDDown = false; }
	void OnJumpPressed();
	void OnInteractPressed();
	void OnLookX(float Value);
	void OnLookY(float Value);

	ALevelDesignSwitch* FindOverlappingSwitch() const;
	ALevelDesignLadder* FindOverlappingLadder() const;
	ALevelDesignLift* FindOverlappingLift() const;

	void MountLadder(ALevelDesignLadder* Ladder);
	void DismountLadder(const FVector& ExitWorldPos);
	void UpdateInteractionPrompt();
};
